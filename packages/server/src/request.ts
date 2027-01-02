import { setTimeout as sleep } from "node:timers/promises";
import type { ErrorResponse } from "@bugme/shared/errors";
import { BugMeError } from "./error.js";

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const FIRST_DELAY_MS = 500;
/** The API's limits reset within a minute. Fail instead of waiting any longer. */
const MAX_WAIT_MS = 60_000;

/** Gets JSON from the API. Tries again if it is busy, failing or unreachable. */
export async function request<T>(url: string, secretKey: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let retryAfterMs: number | undefined;
    let error: BugMeError;
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await response.text();
      const body = parseJson(text);
      if (response.ok && body !== undefined) return body as T;
      error = toError(response, body);
      retryAfterMs = Number(response.headers.get("Retry-After")) * 1000 || undefined;
    } catch (cause) {
      error = new BugMeError("connection_failed", `Could not reach the BugMe API at ${new URL(url).origin}`, { cause });
    }

    const temporary = error.status === undefined || error.status === 429 || error.status >= 500;
    // Doubles each time. Randomness keeps many servers from retrying at the same moment.
    const delay = retryAfterMs ?? FIRST_DELAY_MS * 2 ** (attempt - 1) * (0.5 + Math.random() / 2);
    if (!temporary || attempt >= MAX_ATTEMPTS || delay > MAX_WAIT_MS) throw error;
    await sleep(delay);
  }
}

function toError({ status }: Response, body: unknown): BugMeError {
  const { code, message, requestId } = (body ?? {}) as Partial<ErrorResponse>;
  if (code && message) return new BugMeError(code, message, { status, requestId });
  return new BugMeError("unexpected_response", `Got an unexpected answer (HTTP ${status}). Check apiUrl.`, { status });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
