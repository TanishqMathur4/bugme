import { expect, test } from "vitest";
import { createIdempotencyKey, RefusedError, retryDelay } from "../src/api.js";

test("waits longer after each failure, then stops", () => {
  const failure = new TypeError("Failed to fetch");
  expect(retryDelay(1, failure, 0)).toBe(500);
  expect(retryDelay(1, failure, 1)).toBe(1000);
  expect(retryDelay(2, failure, 1)).toBe(2000);
  expect(retryDelay(3, failure, 1)).toBeUndefined();
});

test("does not retry a refused report", () => {
  expect(retryDelay(1, new RefusedError("invalid key"))).toBeUndefined();
});

test("creates a new idempotency key each time", () => {
  expect(createIdempotencyKey()).toMatch(/^[0-9a-f]{32}$/);
  expect(createIdempotencyKey()).not.toBe(createIdempotencyKey());
});
