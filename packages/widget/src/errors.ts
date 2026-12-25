import type { CapturedError } from "@bugme/shared";
import {
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_ERROR_STACK_LENGTH,
  MAX_ERRORS,
} from "@bugme/shared/limits";
import { safely } from "./safely.js";
import { describe, formatArguments, isErrorLike, stripQueries } from "./text.js";

/** Keeps the most recent errors, oldest first. */
export class ErrorBuffer {
  #errors: CapturedError[] = [];

  add(type: CapturedError["type"], message: string, source?: unknown): void {
    const error: CapturedError = {
      type,
      message: clean(message, MAX_ERROR_MESSAGE_LENGTH),
      time: new Date().toISOString(),
    };
    const stack = stackFrames(source);
    if (stack) error.stack = clean(stack, MAX_ERROR_STACK_LENGTH);

    this.#errors.push(error);
    if (this.#errors.length > MAX_ERRORS) this.#errors.shift();
  }

  list(): CapturedError[] {
    return [...this.#errors];
  }
}

/** Starts recording errors on the page. Returns a function that stops it. */
export function captureErrors(buffer: ErrorBuffer): () => void {
  const onError = (event: ErrorEvent) =>
    safely(() => {
      const message = isErrorLike(event.error) ? describe(event.error) : event.message;
      buffer.add("error", message, event.error);
    }, undefined);

  const onRejection = (event: PromiseRejectionEvent) =>
    safely(() => buffer.add("unhandledrejection", describe(event.reason), event.reason), undefined);

  const originalConsoleError = console.error;
  let active = true;
  let recording = false;
  const patchedConsoleError = function (this: unknown, ...args: unknown[]) {
    // Reading a logged object can log again, so ignore errors logged while recording.
    if (active && !recording) {
      recording = true;
      safely(() => buffer.add("console.error", formatArguments(args), args.find(isErrorLike)), undefined);
      recording = false;
    }
    return originalConsoleError.apply(this, args);
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  console.error = patchedConsoleError;

  return () => {
    active = false;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    // If another tool wrapped console.error after us, restoring would remove its wrapper.
    if (console.error === patchedConsoleError) console.error = originalConsoleError;
  };
}

function clean(text: string, maxLength: number): string {
  // Cut very long text first so that cleaning it stays fast.
  return stripQueries(text.slice(0, maxLength * 4)).slice(0, maxLength);
}

/** The stack without its first line in Chrome, which repeats the message. */
function stackFrames(source: unknown): string | undefined {
  if (!isErrorLike(source) || typeof source.stack !== "string") return undefined;
  const heading = describe(source);
  const frames = source.stack.startsWith(heading) ? source.stack.slice(heading.length) : source.stack;
  return frames.replace(/^\n+/, "");
}
