import type {
  ConfigResponse,
  CreateReportRequest,
  CreateReportResponse,
  ErrorResponse,
} from "@bugme/shared";

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const FIRST_DELAY_MS = 1000;
/** If the API asks for a longer wait than this, show the failure instead of a frozen form. */
const MAX_WAIT_MS = 10_000;

/** The API understood the request and refused it, so sending it again will not help. */
export class RefusedError extends Error {}

class TemporaryError extends Error {
  constructor(readonly retryAfterMs?: number) {
    super("The BugMe API is busy or failing");
  }
}

export class Api {
  readonly #baseUrl: string;
  readonly #projectKey: string;

  constructor(apiUrl: string, projectKey: string) {
    this.#baseUrl = apiUrl.replace(/\/+$/, "");
    this.#projectKey = projectKey;
  }

  async isEnabled(): Promise<boolean> {
    const { enabled } = await this.#request<ConfigResponse>("/v1/config");
    return enabled;
  }

  /** Sends the report. Retries are safe because they repeat the same key. */
  async sendReport(report: CreateReportRequest, idempotencyKey: string): Promise<CreateReportResponse> {
    return this.#requestWithRetries<CreateReportResponse>("/v1/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(report),
    });
  }

  /** Says that the screenshot is uploaded, so the report can be filed. */
  async completeReport(id: string): Promise<void> {
    await this.#requestWithRetries(`/v1/reports/${encodeURIComponent(id)}/complete`, { method: "POST" });
  }

  async #requestWithRetries<T>(path: string, init: RequestInit): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#request<T>(path, init);
      } catch (error) {
        const delay = retryDelay(attempt, error);
        if (delay === undefined) throw error;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  async #request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(this.#baseUrl + path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${this.#projectKey}` },
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;

    if (response.status === 429 || response.status >= 500) {
      const seconds = Number(response.headers.get("Retry-After"));
      throw new TemporaryError(seconds > 0 ? seconds * 1000 : undefined);
    }
    const { code, message, requestId } = (await response.json()) as ErrorResponse;
    throw new RefusedError(`${message} (${code}, request ${requestId})`);
  }
}

/** Milliseconds to wait before the next attempt, or undefined to stop. */
export function retryDelay(attempt: number, error: unknown, random = Math.random()): number | undefined {
  if (attempt >= MAX_ATTEMPTS || error instanceof RefusedError) return undefined;
  if (error instanceof TemporaryError && error.retryAfterMs !== undefined) {
    return error.retryAfterMs <= MAX_WAIT_MS ? error.retryAfterMs : undefined;
  }
  // Doubles each time. Randomness keeps many browsers from retrying at the same moment.
  return FIRST_DELAY_MS * 2 ** (attempt - 1) * (0.5 + random / 2);
}

/** Works on plain http pages too, where crypto.randomUUID does not exist. */
export function createIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
