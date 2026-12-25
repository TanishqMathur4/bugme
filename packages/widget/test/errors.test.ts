import { MAX_ERROR_MESSAGE_LENGTH, MAX_ERRORS } from "@bugme/shared/limits";
import { expect, test } from "vitest";
import { ErrorBuffer } from "../src/errors.js";

test("keeps only the most recent errors, oldest first", () => {
  const buffer = new ErrorBuffer();
  for (let i = 1; i <= MAX_ERRORS + 5; i++) buffer.add("error", `error ${i}`);

  const messages = buffer.list().map((error) => error.message);
  expect(messages).toHaveLength(MAX_ERRORS);
  expect(messages[0]).toBe("error 6");
  expect(messages.at(-1)).toBe(`error ${MAX_ERRORS + 5}`);
});

test("shortens long messages and keeps the stack without repeating the message", () => {
  const buffer = new ErrorBuffer();
  const error = new Error("boom");
  error.stack = "Error: boom\n    at pay (https://a.com/app.js?v=1:3:1)";
  buffer.add("error", "x".repeat(10_000), error);

  const [captured] = buffer.list();
  expect(captured?.message).toHaveLength(MAX_ERROR_MESSAGE_LENGTH);
  expect(captured?.stack).toBe("    at pay (https://a.com/app.js:3:1)");
});
