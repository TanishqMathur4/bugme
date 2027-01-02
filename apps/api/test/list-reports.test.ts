import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { BugMe, type Report } from "../../../packages/server/src/index.js";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db.js";
import { readStorageOptions } from "../src/env.js";
import { createStorage } from "../src/storage.js";
import { createSecretKey } from "../src/store.js";
import { createProject, createTestDatabase, ORIGIN } from "./database.js";

// Reads reports the way a customer does: the server SDK, talking to the real API code.
const API = "https://api.example.com";
let db: Database;
let remove: () => Promise<void>;
let project: Awaited<ReturnType<typeof createProject>>;
let secretKey: string;
let app: ReturnType<typeof createApp>;
let client: BugMe;

beforeAll(async () => {
  ({ db, remove } = await createTestDatabase());
  app = createApp({ db, storage: createStorage(readStorageOptions({})), publicApiUrl: API });
});
afterAll(() => remove());
beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => app.request(url, init));
  project = await createProject(db);
  secretKey = (await createSecretKey(db, project.repo, ["reports:read"])) ?? "";
  client = new BugMe({ secretKey, apiUrl: `${API}/` });
});
afterEach(() => vi.unstubAllGlobals());

interface Values {
  status?: string;
  issue?: number;
  createdAt?: string;
  context?: object;
  token?: string;
  uploaded?: boolean;
}

async function addReport(message: string, values: Values = {}, projectId = project.id): Promise<string> {
  const { status = "pending", issue, createdAt = "2027-01-01T00:00:00Z", context, token, uploaded = false } = values;
  const id = `rep_${randomUUID()}`;
  await db.query(
    `INSERT INTO reports (id, project_id, idempotency_key, message, status, issue_number, created_at, context,
       screenshot_token, screenshot_uploaded)
     VALUES ($1, $2, $1, $3, $4, $5, $6, $7, $8, $9)`,
    [id, projectId, message, status, issue, createdAt, context && JSON.stringify(context), token, uploaded],
  );
  return id;
}

const messages = (reports: Report[]) => reports.map(({ message }) => message);

test("returns everything about a report", async () => {
  const context = { url: "https://shop.example/", userAgent: "Test", viewport: { width: 1, height: 2 }, errors: [] };
  const token = randomUUID();
  const id = await addReport("It broke", { status: "open", issue: 7, context, token, uploaded: true });
  expect(await client.reports.list()).toEqual({
    data: [
      {
        id,
        status: "open",
        message: "It broke",
        context,
        issue: { number: 7, url: `https://github.com/Octocat/${project.repo}/issues/7` },
        screenshotUrl: `${API}/v1/screenshots/${token}`,
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    ],
    nextCursor: null,
  });
});

test("leaves out what is missing, including a screenshot that never arrived", async () => {
  await addReport("It broke", { token: randomUUID() });
  const { data } = await client.reports.list();
  expect(data).toMatchObject([{ status: "pending", context: null, issue: null, screenshotUrl: null }]);
});

test("pages through every report once, newest first, even within one millisecond", async () => {
  for (let i = 0; i < 7; i++) await addReport(`${i}`, { createdAt: `2027-01-01T00:00:00.00000${i}Z` });
  for (let i = 0; i < 3; i++) await addReport("same time", { createdAt: "2026-01-01T00:00:00Z" });

  const first = await client.reports.list({ limit: 2 });
  expect(messages(first.data)).toEqual(["6", "5"]);
  const second = await client.reports.list({ limit: 2, cursor: first.nextCursor ?? "" });
  expect(messages(second.data)).toEqual(["4", "3"]);

  const all: Report[] = [];
  for await (const report of client.reports.listAll({ limit: 2 })) all.push(report);
  expect(messages(all)).toEqual(["6", "5", "4", "3", "2", "1", "0", "same time", "same time", "same time"]);
  expect(new Set(all.map(({ id }) => id)).size).toBe(10);
});

test("a full last page has no next page", async () => {
  await addReport("1");
  await addReport("2");
  expect((await client.reports.list({ limit: 2 })).nextCursor).toBeNull();
});

test("filters by status on every page", async () => {
  for (const status of ["open", "closed", "open", "pending", "open"]) await addReport(status, { status });
  const all: Report[] = [];
  for await (const report of client.reports.listAll({ status: "open", limit: 1 })) all.push(report);
  expect(messages(all)).toEqual(["open", "open", "open"]);
});

test("never shows another project's reports", async () => {
  const other = await createProject(db);
  const id = await addReport("private", {}, other.id);
  expect((await client.reports.list()).data).toEqual([]);
  await expect(client.reports.list({ cursor: id })).rejects.toMatchObject({ code: "invalid_request", status: 422 });
});

test.each([
  ["status", { status: "fixed" as "open" }],
  ["limit", { limit: 0 }],
  ["limit", { limit: 101 }],
  ["limit", { limit: Number.NaN }],
  ["cursor", { cursor: "nonsense" }],
])("names a bad %s", async (field, options) => {
  await expect(client.reports.list(options)).rejects.toMatchObject({
    code: "invalid_request",
    message: expect.stringContaining(`${field}: `),
    requestId: expect.any(String),
  });
});

const get = (key: string, headers = {}) =>
  app.request("/v1/reports", { headers: { Authorization: `Bearer ${key}`, ...headers } });

test("needs an active secret key with the right scope", async () => {
  expect((await get(secretKey)).status).toBe(200);
  expect((await get(project.key)).status).toBe(401); // the public key
  expect((await get("sk_wrong")).status).toBe(401);

  const limited = (await createSecretKey(db, project.repo, [])) ?? "";
  const refused = await get(limited);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ code: "missing_scope" });

  await db.query("UPDATE api_keys SET revoked_at = now() WHERE project_id = $1", [project.id]);
  await expect(client.reports.list()).rejects.toMatchObject({ code: "invalid_key", status: 401 });
});

test("a secret key does not work in a browser or for sending reports", async () => {
  expect((await get(secretKey, { Origin: ORIGIN })).status).toBe(403);
  const response = await app.request("/v1/config", { headers: { Authorization: `Bearer ${secretKey}` } });
  expect(response.status).toBe(401);
});

test("limits requests per IP", async () => {
  const limits = { reportsPerIp: 9, reportsPerProject: 9, configPerIp: 9, screenshotsPerIp: 9, listsPerIp: 1 };
  app = createApp({ db, storage: createStorage(readStorageOptions({})), limits });
  expect((await get(secretKey)).status).toBe(200);
  expect((await get(secretKey)).status).toBe(429);
});

test("keys are stored as hashes, and only for a project that exists", async () => {
  const { rows } = await db.query("SELECT key_hash FROM api_keys WHERE project_id = $1", [project.id]);
  expect(JSON.stringify(rows)).not.toContain(secretKey);
  expect(await createSecretKey(db, "No such project", ["reports:read"])).toBeUndefined();
});
