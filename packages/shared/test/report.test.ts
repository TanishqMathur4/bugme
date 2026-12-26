import { expect, test } from "vitest";
import { createReportSchema, MAX_MESSAGE_LENGTH } from "../src/index.js";

test("trims the message", () => {
  expect(createReportSchema.parse({ message: "  it broke \n" })).toEqual({ message: "it broke" });
});

test.each([
  ["missing", {}],
  ["not a string", { message: 42 }],
  ["only spaces", { message: "   " }],
  ["too long", { message: "x".repeat(MAX_MESSAGE_LENGTH + 1) }],
])("rejects a message that is %s", (_name, body) => {
  expect(createReportSchema.safeParse(body).success).toBe(false);
});

test("removes characters that Postgres cannot store", () => {
  const half = "\u{1F600}".slice(0, 1);
  expect(createReportSchema.parse({ message: `a\0b${half} \u{1F600}` }).message).toBe("ab\uFFFD \u{1F600}");
});
