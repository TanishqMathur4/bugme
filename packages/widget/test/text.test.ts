import { expect, test } from "vitest";
import { formatArguments, stripQueries } from "../src/text.js";

test.each([
  ["GET https://a.com/x?token=abc failed", "GET https://a.com/x failed"],
  ["https://a.com/reset?abc123", "https://a.com/reset"],
  ["https://a.com/#access_token=abc", "https://a.com/"],
  ["at pay (https://a.com/app.js?v=1:10:5)", "at pay (https://a.com/app.js:10:5)"],
  ['fetch "/login?token=abc&next=/" failed', 'fetch "/login" failed'],
  ["Is it broken? user?.name is undefined", "Is it broken? user?.name is undefined"],
])("strips queries from %s", (text, expected) => {
  expect(stripQueries(text)).toBe(expected);
});

const circular: Record<string, unknown> = {};
circular.self = circular;

test.each([
  [["plain", 1, null, undefined], "plain 1 null undefined"],
  [["Hello %s, %d%%", "Ada", 5, "extra"], "Hello Ada, 5% extra"],
  [["%cstyled", "color: red"], "styled"],
  [[new TypeError("bad")], "TypeError: bad"],
  [[{ a: [1] }], '{"a":[1]}'],
  [[circular], "[object Object]"],
  [[Array.from({ length: 10_000 }, () => 1)], "[object Array]"],
])("formats console arguments %#", (args, expected) => {
  expect(formatArguments(args)).toBe(expected);
});
