import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { API, fakeApi, STORAGE } from "./fake-api.js";

// The strictest policy the widget supports. Only connect-src is there for BugMe.
const CSP = `default-src 'none'; script-src 'self'; connect-src ${new URL(API).origin} ${new URL(STORAGE).origin}`;
const OPTIONS = JSON.stringify({ projectKey: "pk_test_demo", apiUrl: API });

/** Bundles a small site that installed the npm package, the way a customer's own build does. */
async function bundle(contents: string): Promise<Record<string, string>> {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: import.meta.dirname },
    bundle: true,
    splitting: true,
    format: "esm",
    outdir: "/site",
    entryNames: "main",
    write: false,
    logLevel: "silent",
  });
  return Object.fromEntries(outputFiles.map(({ path, text }) => [path.replace("/site", ""), text]));
}

/** Serves files next to the demo site, all under the strict policy. */
async function serve(page: Page, files: Record<string, string>) {
  for (const [path, body] of Object.entries(files)) {
    const contentType = path.endsWith(".js") ? "text/javascript" : "text/html";
    await page.route(`**${path}`, (route) =>
      route.fulfill({ body, contentType, headers: { "Content-Security-Policy": CSP } }),
    );
  }
}

const installs = {
  "script tag": async () => ({
    "/site.html": '<!doctype html><p>A site</p><script src="/widget.js"></script><script src="/main.js"></script>',
    "/main.js": `BugMe.init(${OPTIONS});`,
  }),
  "npm, import": async () => ({
    "/site.html": '<!doctype html><p>A site</p><script type="module" src="/main.js"></script>',
    ...(await bundle(`import { init } from "@bugme/widget"; init(${OPTIONS});`)),
  }),
  "npm, require": async () => ({
    "/site.html": '<!doctype html><p>A site</p><script type="module" src="/main.js"></script>',
    ...(await bundle(`const { init } = require("@bugme/widget"); init(${OPTIONS});`)),
  }),
};

for (const [name, files] of Object.entries(installs)) {
  test(`works under a strict CSP: ${name}`, async ({ page }) => {
    const { reports, steps } = await fakeApi(page);
    await serve(page, await files());
    await page.goto("/site.html");

    const launcher = page.getByRole("button", { name: "Report a bug" });
    await expect(launcher).toHaveCSS("position", "fixed"); // the styles are not blocked
    await launcher.click();
    await page.getByLabel("What went wrong?").fill("It broke");
    await expect(page.getByRole("img", { name: "Screenshot of this page" })).toBeVisible();
    await page.getByRole("button", { name: "Send report" }).click();
    await expect(page.getByText("your report was sent. Report ID: rep_test")).toBeVisible();
    expect(reports).toMatchObject([{ message: "It broke", screenshot: true }]);
    expect(steps).toEqual(["upload", "complete"]);
  });
}

test("a bundler keeps the screenshot code out of the first load", async ({ page }) => {
  await fakeApi(page);
  await serve(page, await installs["npm, import"]());
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(new URL(request.url()).pathname);
  });
  await page.goto("/site.html");
  await page.getByRole("button", { name: "Report a bug" }).waitFor();
  expect(scripts.filter((path) => path.includes("html2canvas") || path.includes("screenshot"))).toEqual([]);
  await page.getByRole("button", { name: "Report a bug" }).click();
  await expect(page.getByRole("img", { name: "Screenshot of this page" })).toBeVisible();
  expect(scripts.some((path) => path.includes("screenshot"))).toBe(true);
});

test("importing the package on a server is safe", async () => {
  const name: string = "@bugme/widget"; // a plain string, so that type checking does not need a build first
  const { init } = (await import(name)) as { init(options: object): { open(): void; destroy(): void } };
  const widget = init({ projectKey: "pk_test_demo", apiUrl: API });
  widget.open();
  widget.destroy();
});
