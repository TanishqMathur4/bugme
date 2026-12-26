import { expect, test } from "vitest";
import { LatencyRecorder } from "../src/latency.js";
import { RateLimiter } from "../src/rate-limit.js";

test("allows the limit in each window, separately for each key", () => {
  const limiter = new RateLimiter(2, 60_000);
  expect([limiter.hit("a", 0), limiter.hit("a", 1), limiter.hit("a", 30_000)]).toEqual([0, 0, 30]);
  expect(limiter.hit("b", 30_000)).toBe(0);
  expect(limiter.hit("a", 60_000)).toBe(0);
});

test("reports the p95 of requests since the last time", () => {
  const latency = new LatencyRecorder();
  for (let ms = 1; ms <= 100; ms++) latency.add(ms);
  expect(latency.flush()).toEqual({ count: 100, p95Ms: 95 });
  expect(latency.flush()).toBeUndefined();
});
