import type { CreateReportResponse, ErrorResponse } from "@bugme/shared";
import { expect, test, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createGitHubIssues, type CreateIssue } from "../src/github.js";

const ORIGIN = "http://localhost:5173";

function setup(createIssue: CreateIssue = async () => undefined) {
  const issue = vi.fn(createIssue);
  const logError = vi.fn();
  const app = createApp({ allowedOrigins: [ORIGIN], createIssue: issue, logError });
  const post = (body: string, origin = ORIGIN) =>
    app.request("/v1/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body,
    });
  return { app, issue, logError, post };
}

test("files a valid report and returns its ID", async () => {
  const { issue, post } = setup();
  const response = await post(JSON.stringify({ message: " It broke " }));
  const { id } = (await response.json()) as CreateReportResponse;

  expect(response.status).toBe(201);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  expect(id).toMatch(/^rep_/);
  expect(issue).toHaveBeenCalledExactlyOnceWith({ id, message: "It broke" });
});

test.each([
  ["bad JSON", "{"],
  ["an empty message", JSON.stringify({ message: "" })],
  ["an oversized body", JSON.stringify({ message: "x".repeat(300_000) })],
])("rejects %s", async (_name, body) => {
  const { issue, post } = setup();
  const response = await post(body);

  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({
    code: "invalid_request",
    message: expect.any(String),
    requestId: expect.any(String),
  });
  expect(issue).not.toHaveBeenCalled();
});

test("answers the preflight request for an allowed origin only", async () => {
  const { app } = setup();
  const preflight = (origin: string) =>
    app.request("/v1/reports", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });

  const allowed = await preflight(ORIGIN);
  expect(allowed.status).toBe(204);
  expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  expect(allowed.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  expect(allowed.headers.get("Access-Control-Allow-Headers")?.toLowerCase()).toContain("content-type");

  const blocked = await preflight("https://evil.example");
  expect(blocked.headers.get("Access-Control-Allow-Origin")).toBeNull();
});

test("blocks a report from another origin before it reaches GitHub", async () => {
  const { issue, post } = setup();
  const response = await post(JSON.stringify({ message: "spam" }), "https://evil.example");

  expect(response.status).toBe(403);
  expect(((await response.json()) as ErrorResponse).code).toBe("origin_not_allowed");
  expect(issue).not.toHaveBeenCalled();
});

test("hides GitHub details and the token when GitHub fails", async () => {
  const createIssue = createGitHubIssues({
    token: "secret-token",
    owner: "octocat",
    repo: "test",
    fetch: async () => new Response("Bad credentials", { status: 401 }),
  });
  const { logError, post } = setup(createIssue);
  const response = await post(JSON.stringify({ message: "It broke" }));
  const text = await response.text();
  const logs = JSON.stringify(logError.mock.calls);

  expect(response.status).toBe(500);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  expect(text).not.toMatch(/secret-token|Bad credentials/);
  expect(logs).toContain("Bad credentials");
  expect(logs).toContain(JSON.parse(text).requestId);
  expect(logs).not.toContain("secret-token");
});
