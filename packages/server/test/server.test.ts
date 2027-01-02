import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BugMe, BugMeError } from "../src/index.js";

// How the SDK handles failures. apps/api/test/list-reports.test.ts runs it against the API itself.
const options = { secretKey: "sk_test", apiUrl: "https://api.example.com" };
const page = { data: [], nextCursor: null };
const send = vi.fn<typeof fetch>();

beforeEach(() => {
  send.mockReset();
  vi.stubGlobal("fetch", send);
});
afterEach(() => vi.unstubAllGlobals());

const refusal = (status: number, code: string, headers = {}) =>
  Response.json({ code, message: "Fix this.", requestId: "r1" }, { status, headers });

/** Lists reports. Returns the result or the error, and how long it took. */
async function list() {
  const started = performance.now();
  const result = await new BugMe(options).reports.list().catch((error: unknown) => error);
  return { result, ms: performance.now() - started };
}

test("explains wrong options right away", () => {
  expect(() => new BugMe({ ...options, secretKey: undefined })).toThrow("secretKey");
  expect(() => new BugMe({ ...options, secretKey: "pk_public" })).toThrow("sk_");
  expect(() => new BugMe({ ...options, apiUrl: "api.example.com" })).toThrow("apiUrl");
});

test("sends the key and only the options that are set", async () => {
  send.mockResolvedValue(Response.json(page));
  await new BugMe(options).reports.list({ status: "open" });
  expect(send.mock.calls[0]?.[0]).toBe("https://api.example.com/v1/reports?status=open");
  expect(send.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: "Bearer sk_test" });
});

test("tries again when the API is busy, failing or unreachable", async () => {
  send
    .mockResolvedValueOnce(refusal(429, "rate_limited", { "Retry-After": "1" }))
    .mockRejectedValueOnce(new TypeError("fetch failed"))
    .mockResolvedValueOnce(Response.json(page));
  const { result, ms } = await list();
  expect(result).toEqual(page);
  expect(ms).toBeGreaterThan(990); // waited as long as the API asked
});

test("gives up after 3 attempts", async () => {
  send.mockImplementation(async () => refusal(500, "internal_error"));
  const { result } = await list();
  expect(result).toBeInstanceOf(BugMeError);
  expect(result).toMatchObject({ code: "internal_error", message: "Fix this.", status: 500, requestId: "r1" });
  expect(send).toHaveBeenCalledTimes(3);
});

test("does not repeat a refused request, or wait for minutes", async () => {
  send.mockResolvedValueOnce(refusal(401, "invalid_key"));
  expect((await list()).result).toMatchObject({ code: "invalid_key" });
  send.mockResolvedValueOnce(refusal(429, "rate_limited", { "Retry-After": "3600" }));
  expect((await list()).result).toMatchObject({ code: "rate_limited" });
  expect(send).toHaveBeenCalledTimes(2);
});

test("explains an unreachable API and an answer from something else", async () => {
  const cause = new TypeError("fetch failed");
  send.mockRejectedValue(cause);
  const { result } = await list();
  expect(result).toMatchObject({ code: "connection_failed", status: undefined, cause });
  expect(JSON.stringify(result) + String(result)).not.toContain("sk_test");
  send.mockReset();
  send.mockResolvedValue(new Response("<h1>Not here</h1>", { status: 404 }));
  expect((await list()).result).toMatchObject({ code: "unexpected_response", status: 404 });
});
