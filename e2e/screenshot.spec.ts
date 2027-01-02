import { expect, test, type Page } from "@playwright/test";
import { API, fakeApi } from "./fake-api.js";

const SCREENSHOT = { name: "Screenshot of this page" };

const openForm = (page: Page) => page.getByRole("button", { name: "Report a bug" }).click();

/** Opens the form, returns the exact pixels of the preview, and closes the form again. */
async function capture(page: Page): Promise<string> {
  await openForm(page);
  const pixels = await page
    .getByRole("img", SCREENSHOT)
    .evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  await page.getByRole("button", { name: "Cancel" }).click();
  return pixels;
}

/** Replaces the page with one kind of private content at a time. Sizes are fixed, so only the content differs. */
async function show(page: Page, kind: string, secret: string) {
  await page.evaluate(
    ({ kind, secret }) => {
      const box = document.createElement("div");
      box.style.cssText = "width: 400px; height: 200px; overflow: hidden";
      const input = (type: string, value: string) => {
        const element = document.createElement("input");
        element.type = type;
        element.value = value;
        return element;
      };
      const block = (attribute?: string) => {
        const element = document.createElement("div");
        element.style.cssText = "width: 300px; height: 100px; overflow: hidden";
        if (attribute) element.setAttribute(attribute, "");
        element.textContent = secret;
        return element;
      };
      const long = secret.length > 5;
      const make: Record<string, () => HTMLElement> = {
        "visible text": () => block(),
        password: () => input("password", secret),
        "text input": () => input("text", secret),
        "empty or filled input": () => {
          const element = input("text", long ? secret : "");
          element.placeholder = "Your name";
          return element;
        },
        date: () => input("date", long ? "2001-02-03" : "1999-11-12"),
        range: () => input("range", long ? "90" : "10"),
        checkbox: () => {
          const element = input("checkbox", "on");
          element.checked = long;
          return element;
        },
        textarea: () => {
          const element = document.createElement("textarea");
          element.value = secret;
          return element;
        },
        select: () => {
          const element = document.createElement("select");
          element.add(new Option("Option one"));
          element.add(new Option("Option two"));
          element.selectedIndex = long ? 1 : 0;
          return element;
        },
        "rich text editor": () => block("contenteditable"),
        "hidden element": () => block("data-bugme-hide"),
        "visible child of a hidden element": () => {
          const element = block("data-bugme-hide");
          const child = block();
          child.style.setProperty("visibility", "visible", "important");
          element.replaceChildren(child);
          return element;
        },
        "::before of a hidden element": () => {
          const style = document.createElement("style");
          style.textContent = `.before::before { content: "${secret}"; visibility: visible; }`;
          const element = block("data-bugme-hide");
          element.className = "before";
          element.replaceChildren(style);
          return element;
        },
        "input in a shadow root": () => {
          const element = block();
          element.attachShadow({ mode: "open" }).append(input("text", secret));
          return element;
        },
        "shadow root of a hidden element": () => {
          const element = block("data-bugme-hide");
          element.attachShadow({ mode: "open" }).append(block());
          return element;
        },
        iframe: () => {
          const element = document.createElement("iframe");
          element.srcdoc = `<p>${secret}</p><input value="${secret}">`;
          return element;
        },
      };
      const element = make[kind]?.();
      if (!element) throw new Error(`No such content: ${kind}`);
      box.append(element);
      document.body.querySelectorAll(":scope > :not([data-bugme])").forEach((old) => old.remove());
      document.body.prepend(box);
    },
    { kind, secret },
  );
}

test("the preview shows the page", async ({ page }) => {
  await fakeApi(page);
  await page.goto("/");
  await show(page, "visible text", "abc");
  const first = await capture(page);
  expect(await capture(page)).toBe(first); // so the masking tests can compare pixels
  await show(page, "visible text", "correct horse battery");
  expect(await capture(page)).not.toBe(first);
});

for (const kind of [
  "password",
  "text input",
  "empty or filled input",
  "date",
  "range",
  "checkbox",
  "textarea",
  "select",
  "rich text editor",
  "hidden element",
  "visible child of a hidden element",
  "::before of a hidden element",
  "input in a shadow root",
  "shadow root of a hidden element",
  "iframe",
]) {
  // If any trace of the secret were drawn, two different secrets would give different pixels.
  test(`masked in the screenshot: ${kind}`, async ({ page }) => {
    await fakeApi(page);
    await page.goto("/");
    await show(page, kind, "abc");
    const first = await capture(page);
    await show(page, kind, "correct horse battery");
    expect(await capture(page)).toBe(first);
  });
}

test("taking a screenshot does not change the page", async ({ page }) => {
  await fakeApi(page);
  await page.goto("/");
  await show(page, "password", "hunter2");
  await capture(page);
  await expect(page.locator("input[type=password]")).toHaveValue("hunter2");
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("the screenshot code loads only when the form opens, and only if it is on", async ({ page }) => {
  await fakeApi(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));

  await page.goto("/");
  await page.evaluate((apiUrl) => {
    const { BugMe } = window as unknown as { BugMe: { init(options: object): { destroy(): void } } };
    BugMe.init({}).destroy();
    BugMe.init({ projectKey: "pk_test_demo", apiUrl, screenshots: false });
  }, API);
  await openForm(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Report a bug" })).toBeVisible();
  expect(requests).not.toContain("/screenshot.js");

  await capture(page);
  await capture(page);
  expect(requests.filter((path) => path === "/screenshot.js")).toHaveLength(1);
});

test("a removed screenshot stays removed when the form opens again", async ({ page }) => {
  await fakeApi(page);
  await page.goto("/");
  await openForm(page);
  await expect(page.getByRole("img", SCREENSHOT)).toBeVisible();
  await page.getByRole("button", { name: "Remove screenshot" }).click();
  await expect(page.getByRole("img", SCREENSHOT)).toHaveCount(0);

  await page.getByRole("button", { name: "Cancel" }).click();
  await openForm(page);
  await page.waitForTimeout(500);
  await expect(page.getByRole("img", SCREENSHOT)).toHaveCount(0);
});

test("the form works when the screenshot code cannot load", async ({ page }) => {
  await fakeApi(page);
  const uncaught: Error[] = [];
  page.on("pageerror", (error) => uncaught.push(error));
  await page.route("**/screenshot.js", (route) => route.abort());
  const failed = page.waitForEvent("requestfailed");
  await page.goto("/");
  await openForm(page);
  await failed;
  await expect(page.getByText("Taking a screenshot")).toBeHidden();
  await expect(page.getByLabel("What went wrong?")).toBeEditable();
  expect(uncaught).toEqual([]);
});

/** Sends a report once the screenshot is visible. */
async function report(page: Page, { removeScreenshot = false } = {}) {
  await page.goto("/");
  await openForm(page);
  await page.getByLabel("What went wrong?").fill("It broke");
  await expect(page.getByRole("img", SCREENSHOT)).toBeVisible();
  if (removeScreenshot) await page.getByRole("button", { name: "Remove screenshot" }).click();
  await page.getByRole("button", { name: "Send report" }).click();
}

test("uploads the screenshot, then completes the report", async ({ page, browserName }) => {
  const { reports, steps, uploads } = await fakeApi(page);
  await report(page);
  await expect(page.getByText("your report was sent. Report ID: rep_test")).toBeVisible();
  expect(reports).toMatchObject([{ message: "It broke", screenshot: true }]);
  expect(steps).toEqual(["upload", "complete"]);

  const form = uploads[0]?.toString("latin1") ?? "";
  expect(form).toContain("screenshots/rep_test.jpg");
  expect(form.indexOf('name="Policy"')).toBeLessThan(form.indexOf('name="file"')); // S3 needs the file last
  // How a JPEG starts. Playwright can't see file contents in WebKit, though they are sent.
  if (browserName !== "webkit") expect(form).toContain("\xff\xd8\xff");
});

test("a removed screenshot is not sent", async ({ page }) => {
  const { reports, steps } = await fakeApi(page);
  await report(page, { removeScreenshot: true });
  await expect(page.getByText("Report ID: rep_test")).toBeVisible();
  expect(reports[0]).not.toHaveProperty("screenshot");
  expect(steps).toEqual([]);
});

test("a failed upload still sends the report, and says so", async ({ page }) => {
  const { reports, steps } = await fakeApi(page, { uploadStatus: 403 });
  await report(page);
  await expect(page.getByText("sent, but without the screenshot. Report ID: rep_test")).toBeVisible();
  expect(reports).toHaveLength(1);
  expect(steps).toEqual(["upload"]);
});
