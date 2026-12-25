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
