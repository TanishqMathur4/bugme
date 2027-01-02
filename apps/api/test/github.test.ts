import { createReportSchema } from "@bugme/shared";
import * as limits from "@bugme/shared/limits";
import { expect, test, vi } from "vitest";
import { createGitHub, issueBody, issueTitle } from "../src/github.js";

const repo = { owner: "octocat", repo: "test" };

function setup(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  const github = createGitHub({ getToken: async () => "t0ken", apiUrl: "https://api.test", publicApiUrl: "https://bugme.test", fetch });
  return { fetch, github };
}

test("creates an issue in the project's repo and returns its number", async () => {
  const { fetch, github } = setup(Response.json({ number: 7 }, { status: 201 }));
  const report = { id: "rep_1", message: "Checkout is broken\nNothing happens" };
  expect(await github.createIssue(repo, report)).toBe(7);

  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe("https://api.test/repos/octocat/test/issues");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer t0ken");
  const sent = JSON.parse(String(init?.body));
  expect(sent.title).toBe("Checkout is broken");
  expect(sent.body).toContain("Nothing happens");
  expect(sent.body).toContain("rep_1");
});

test.each([200, 401, 404, 500])("treats status %i as a failure to create", async (status) => {
  const { github } = setup(new Response("details", { status }));
  await expect(github.createIssue(repo, { id: "rep_1", message: "x" })).rejects.toThrow(String(status));
});

test("finds an earlier issue by its report ID, looking past the first page", async () => {
  const report = { id: "rep_1", message: "x", createdAt: new Date() };
  const others = Array.from({ length: 100 }, (_, number) => ({ number, body: null }));
  const { github } = setup(Response.json(others), Response.json([{ number: 500, body: issueBody(report, "") }]));
  expect(await github.findIssue(repo, report)).toBe(500);

  const { github: empty } = setup(Response.json([{ number: 1, body: "rep_1 is mentioned here" }]));
  expect(await empty.findIssue(repo, report)).toBeUndefined();
});

test("links the screenshot, and keeps the report ID last so the issue can be found again", () => {
  const body = issueBody({ id: "rep_1", message: "x", screenshotToken: "t0ken" }, "https://bugme.test");
  expect(body).toContain("(https://bugme.test/v1/screenshots/t0ken)");
  expect(body.endsWith("`rep_1`")).toBe(true);
  expect(issueBody({ id: "rep_1", message: "x" }, "https://bugme.test")).not.toContain("screenshot");
});

test("shortens long titles", () => {
  expect(issueTitle("x".repeat(200))).toHaveLength(80);
});

test("a message cannot close its own code block", () => {
  const body = issueBody({ id: "rep_1", message: "```\n@octocat" }, "");
  expect(body.startsWith("````text\n")).toBe(true);
  expect(body).toContain("\n````\n");
});

test("lists the context and errors", () => {
  const body = issueBody({
    id: "rep_1",
    message: "It broke",
    context: {
      url: "https://example.com/cart",
      userAgent: "TestBrowser/1.0",
      viewport: { width: 1280, height: 720 },
      errors: [
        { type: "error", message: "x is not defined", stack: "at pay (cart.js:3:1)", time: "2026-12-25T10:00:00.000Z" },
      ],
    },
  }, "");
  for (const text of ["https://example.com/cart", "TestBrowser/1.0", "1280 x 720", "x is not defined", "cart.js:3:1"]) {
    expect(body).toContain(text);
  }
});

test("the longest valid report fits in a GitHub issue", () => {
  const report = createReportSchema.parse({
    message: "x".repeat(limits.MAX_MESSAGE_LENGTH),
    context: {
      url: "x".repeat(limits.MAX_URL_LENGTH),
      userAgent: "x".repeat(limits.MAX_USER_AGENT_LENGTH),
      viewport: { width: 1280, height: 720 },
      errors: Array.from({ length: limits.MAX_ERRORS }, () => ({
        type: "unhandledrejection",
        message: "x".repeat(limits.MAX_ERROR_MESSAGE_LENGTH),
        stack: "x".repeat(limits.MAX_ERROR_STACK_LENGTH),
        time: "2026-12-25T10:00:00.000Z",
      })),
    },
  });
  expect(issueBody({ id: "rep_1", ...report, screenshotToken: "x".repeat(43) }, "https://bugme.test").length).toBeLessThan(65_536);
});
