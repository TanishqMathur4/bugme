import { expect, test, type Page } from "@playwright/test";
import { API, fakeApi } from "./fake-api.js";

async function report(page: Page, message = "It broke") {
  await page.getByRole("button", { name: "Report a bug" }).click();
  await page.getByLabel("What went wrong?").fill(message);
  await page.getByRole("button", { name: "Send report" }).click();
}

test("sends the message with errors and page details, without query strings", async ({ page }) => {
  const { reports } = await fakeApi(page);
  await page.goto("/?token=page-secret#fragment-secret");
  await page.click("#throw");
  await page.click("#reject");
  await page.click("#log");
  await report(page, "Checkout is broken");
  await expect(page.getByText("Report ID: rep_test")).toBeVisible();

  expect(reports).toHaveLength(1);
  const [sent] = reports;
  expect(sent?.message).toBe("Checkout is broken");
  expect(sent?.context?.url).toBe("http://localhost:5199/");
  expect(sent?.context?.userAgent).toBe(await page.evaluate(() => navigator.userAgent));
  expect(sent?.context?.viewport).toEqual(page.viewportSize());
  expect(sent?.context?.errors.map(({ type, message }) => [type, message])).toEqual([
    ["error", expect.stringContaining("TypeError")],
    ["unhandledrejection", "Error: Payment service did not answer"],
    ["console.error", 'Could not load https://shop.example/orders {"status":500}'],
  ]);
  expect(sent?.context?.errors[0]?.stack).toContain("demo.js");
  expect(JSON.stringify(sent)).not.toContain("secret");
});

test("the site keeps working when the API is offline", async ({ page }) => {
  const uncaught: Error[] = [];
  page.on("pageerror", (error) => uncaught.push(error));
  await page.route(`${API}/**`, (route) => route.abort("connectionrefused"));
  await page.goto("/");
  await report(page);

  // Three attempts, with waits in between.
  await expect(page.getByText("could not be sent")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel("What went wrong?")).toHaveValue("It broke");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.click("#count");
  await expect(page.locator("#clicks")).toHaveText("1");
  expect(uncaught).toEqual([]);
});

test("the site keeps working when the widget cannot load or start", async ({ page }) => {
  const uncaught: Error[] = [];
  page.on("pageerror", (error) => uncaught.push(error));

  await fakeApi(page);
  await page.route("**/widget.js", (route) => route.abort());
  await page.goto("/");
  await page.click("#count");
  await expect(page.locator("#clicks")).toHaveText("1");

  await page.unroute("**/widget.js");
  await page.addInitScript(() => {
    Element.prototype.attachShadow = () => {
      throw new Error("not supported");
    };
  });
  await page.reload();
  await page.click("#count");
  await expect(page.locator("#clicks")).toHaveText("1");
  expect(uncaught).toEqual([]);
});

test("page styles and shortcuts do not affect the form", async ({ page }) => {
  await fakeApi(page);
  await page.goto("/");
  await page.addStyleTag({
    content: "div, button, dialog, textarea { display: none !important; color: red !important; }",
  });
  await page.evaluate(() => {
    document.addEventListener("keydown", () => (document.title = "shortcut fired"));
  });
  const launcher = page.getByRole("button", { name: "Report a bug" });
  await expect(launcher).toHaveCSS("color", "rgb(255, 255, 255)");
  await launcher.click();
  await page.getByLabel("What went wrong?").pressSequentially("typing");
  await expect(page).toHaveTitle("BugMe demo site");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("init is safe to repeat, and destroy cleans up", async ({ page }) => {
  await fakeApi(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Report a bug" })).toBeVisible();
  const result = await page.evaluate(() => {
    const { BugMe } = window as unknown as {
      BugMe: { init(options: object): { destroy(): void } };
    };
    const patched = console.error;
    const first = BugMe.init({});
    const same = first === BugMe.init({});
    const before = document.querySelectorAll("[data-bugme]").length;
    first.destroy();
    const after = document.querySelectorAll("[data-bugme]").length;
    return { same, before, after, restored: console.error !== patched };
  });
  expect(result).toEqual({ same: true, before: 1, after: 0, restored: true });
});

test("retries a failing API with the same idempotency key", async ({ page }) => {
  const { reports, keys } = await fakeApi(page, { statuses: [503, 503, 201] });
  await page.goto("/");
  await report(page);
  await expect(page.getByText("Report ID: rep_test")).toBeVisible({ timeout: 10_000 });
  expect(reports).toHaveLength(3);
  expect(keys[0]).toBeTruthy();
  expect(new Set(keys).size).toBe(1);
});

test("the remote off switch hides the button", async ({ page }) => {
  await fakeApi(page, { config: { json: { enabled: false } } });
  const answered = page.waitForResponse(`${API}/v1/config`);
  await page.goto("/");
  await answered;
  await page.click("#count");
  await expect(page.locator("[data-bugme]")).toHaveCount(0);
});

test("a refused key hides the button and tells the developer why", async ({ page }) => {
  await fakeApi(page, {
    config: { status: 401, json: { code: "invalid_key", message: "Check projectKey.", requestId: "r1" } },
  });
  const warning = page.waitForEvent("console", (message) => message.type() === "warning");
  await page.goto("/");
  expect((await warning).text()).toBe("BugMe: Check projectKey. (invalid_key, request r1)");
  await expect(page.locator("[data-bugme]")).toHaveCount(0);
});
