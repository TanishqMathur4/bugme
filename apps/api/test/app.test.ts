import { createHmac, randomUUID } from "node:crypto";
import type { CreateReportResponse, ErrorResponse } from "@bugme/shared";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db.js";
import { createProject, createTestDatabase, ORIGIN } from "./database.js";

const SECRET = "webhook-secret";
let db: Database;
let remove: () => Promise<void>;
let project: Awaited<ReturnType<typeof createProject>>;

beforeAll(async () => {
  ({ db, remove } = await createTestDatabase());
});
afterAll(() => remove());
beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  project = await createProject(db);
});

type App = ReturnType<typeof createApp>;
const generous = { reportsPerIp: 1000, reportsPerProject: 1000, configPerIp: 1000 };
const newApp = (options = {}) => createApp({ db, webhookSecret: SECRET, limits: generous, ...options });

function post(app: App, body: string, headers: Record<string, string> = {}) {
  return app.request("/v1/reports", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${project.key}`,
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
      Origin: ORIGIN,
      ...headers,
    },
    body,
  });
}
const valid = JSON.stringify({ message: "It broke" });
const code = async (response: Response) => ((await response.json()) as ErrorResponse).code;

async function reports() {
  const { rows } = await db.query(
    `SELECT r.id, r.message, r.status, j.id IS NOT NULL AS queued
     FROM reports r LEFT JOIN jobs j ON j.report_id = r.id WHERE r.project_id = $1`,
    [project.id],
  );
  return rows;
}

test("saves the report and a job, and returns the report ID", async () => {
  const response = await post(newApp(), JSON.stringify({ message: " It broke " }));
  const { id } = (await response.json()) as CreateReportResponse;

  expect(response.status).toBe(201);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(response.headers.get("X-Request-Id")).toBeTruthy();
  expect(await reports()).toEqual([{ id, message: "It broke", status: "pending", queued: true }]);
});

test("10 identical requests at once create one report", async () => {
  const app = newApp();
  const headers = { "Idempotency-Key": "same" };
  const responses = await Promise.all(Array.from({ length: 10 }, () => post(app, valid, headers)));
  const ids = await Promise.all(
    responses.map(async (response) => ((await response.json()) as CreateReportResponse).id),
  );

  expect(responses.map((response) => response.status).sort()).toEqual([...Array(9).fill(200), 201]);
  expect(new Set(ids).size).toBe(1);
  expect(await reports()).toHaveLength(1);
});

test.each([
  ["bad JSON", "{", {}],
  ["an empty message", JSON.stringify({ message: "" }), {}],
  ["an oversized body", JSON.stringify({ message: "x".repeat(300_000) }), {}],
  ["a missing idempotency key", valid, { "Idempotency-Key": "" }],
])("rejects %s", async (_name, body, headers) => {
  const response = await post(newApp(), body, headers);
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({
    code: "invalid_request",
    message: expect.any(String),
    requestId: expect.any(String),
  });
  expect(await reports()).toEqual([]);
});

test("rejects unknown and revoked keys", async () => {
  const app = newApp();
  expect(await code(await post(app, valid, { Authorization: "Bearer pk_wrong" }))).toBe("invalid_key");
  expect(await code(await post(app, valid, { Authorization: "" }))).toBe("invalid_key");
  await db.query("UPDATE api_keys SET revoked_at = now() WHERE project_id = $1", [project.id]);
  const revoked = await post(app, valid);
  expect(revoked.status).toBe(401);
  expect(await reports()).toEqual([]);
});

test("rejects other origins and names the one to add", async () => {
  const response = await post(newApp(), valid, { Origin: "https://evil.example" });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    code: "origin_not_allowed",
    message: expect.stringContaining("https://evil.example"),
  });
  expect(await reports()).toEqual([]);
});

test("the off switch shows in the config and stops reports", async () => {
  const app = newApp();
  const config = async () => {
    const response = await app.request("/v1/config", {
      headers: { Authorization: `Bearer ${project.key}`, Origin: ORIGIN },
    });
    return response.json();
  };
  expect(await config()).toEqual({ enabled: true });
  await db.query("UPDATE projects SET enabled = false WHERE id = $1", [project.id]);
  expect(await config()).toEqual({ enabled: false });
  expect(await code(await post(app, valid))).toBe("project_disabled");
});

test("answers the preflight request with every header the widget sends", async () => {
  const response = await newApp().request("/v1/reports", {
    method: "OPTIONS",
    headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" },
  });
  expect(response.status).toBe(204);
  const allowed = response.headers.get("Access-Control-Allow-Headers")?.toLowerCase();
  for (const header of ["authorization", "content-type", "idempotency-key"]) {
    expect(allowed).toContain(header);
  }
});

test("limits reports per IP and per project", async () => {
  let ip = "1.1.1.1";
  const clientIp = () => ip;
  const perIp = newApp({ clientIp, limits: { ...generous, reportsPerIp: 1 } });
  expect((await post(perIp, valid)).status).toBe(201);
  const blocked = await post(perIp, valid);
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
  ip = "2.2.2.2";
  expect((await post(perIp, valid)).status).toBe(201);

  const perProject = newApp({ clientIp, limits: { ...generous, reportsPerProject: 1 } });
  expect((await post(perProject, valid)).status).toBe(201);
  ip = "3.3.3.3";
  expect(await code(await post(perProject, valid))).toBe("rate_limited");
});

test("hides the cause of an internal error", async () => {
  const broken = { query: () => Promise.reject(new Error("db-password")) } as unknown as Database;
  const response = await post(newApp({ db: broken }), valid);
  const text = await response.text();
  expect(response.status).toBe(500);
  expect(text).not.toContain("db-password");
  const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
  expect(logs).toContain(JSON.parse(text).requestId);
});

async function addFiledReport() {
  await post(newApp(), valid);
  await db.query("UPDATE reports SET status = 'open', issue_number = 7 WHERE project_id = $1", [project.id]);
}

function webhook(
  state: "open" | "closed",
  { delivery = String(randomUUID()), secret = SECRET, app = newApp() } = {},
) {
  const body = JSON.stringify({
    issue: { number: 7, state },
    repository: { name: project.repo, owner: { login: "octocat" } },
  });
  return app.request("/webhooks/github", {
    method: "POST",
    headers: {
      "X-GitHub-Event": "issues",
      "X-GitHub-Delivery": delivery,
      "X-Hub-Signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
    },
    body,
  });
}

test("a closed issue closes its report, and a repeated delivery is ignored", async () => {
  await addFiledReport();
  expect((await webhook("closed", { delivery: `first-${project.id}` })).status).toBe(204);
  expect(await reports()).toMatchObject([{ status: "closed" }]);
  await webhook("open");
  expect(await reports()).toMatchObject([{ status: "open" }]);
  await webhook("closed", { delivery: `first-${project.id}` });
  expect(await reports()).toMatchObject([{ status: "open" }]);
});

test("a forged webhook is rejected", async () => {
  await addFiledReport();
  const response = await webhook("closed", { secret: "guess" });
  expect(response.status).toBe(401);
  expect(await reports()).toMatchObject([{ status: "open" }]);
});

test("without a secret there is no webhook route", async () => {
  expect((await webhook("closed", { app: newApp({ webhookSecret: undefined }) })).status).toBe(404);
});
