import { createReportSchema } from "@bugme/shared";
import * as limits from "@bugme/shared/limits";
import { expect, test, vi } from "vitest";
import { createGitHubIssues, issueBody, issueTitle } from "../src/github.js";

function setup(response: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  const createIssue = createGitHubIssues({ token: "t0ken", owner: "octocat", repo: "test", fetch });
  return { fetch, createIssue };
}

test("creates an issue in the configured repo", async () => {
  const { fetch, createIssue } = setup(new Response("{}", { status: 201 }));
  await createIssue({ id: "rep_1", message: "Checkout is broken\nNothing happens" });

  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe("https://api.github.com/repos/octocat/test/issues");
  expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer t0ken");
  const sent = JSON.parse(String(init?.body));
  expect(sent.title).toBe("Checkout is broken");
  expect(sent.body).toContain("Nothing happens");
  expect(sent.body).toContain("rep_1");
});

test.each([200, 401, 404, 500])("treats status %i as a failure", async (status) => {
  const { createIssue } = setup(new Response("details", { status }));
  await expect(createIssue({ id: "rep_1", message: "x" })).rejects.toThrow(String(status));
});

test("shortens long titles", () => {
  expect(issueTitle("x".repeat(200))).toHaveLength(80);
});

test("a message cannot close its own code block", () => {
  const body = issueBody({ id: "rep_1", message: "```\n@octocat" });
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
  });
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
  expect(issueBody({ id: "rep_1", ...report }).length).toBeLessThan(65_536);
});
