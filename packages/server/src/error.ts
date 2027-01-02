import type { ErrorCode } from "@bugme/shared/errors";

/**
 * A code from the API, or one of two that the SDK adds:
 * `connection_failed` if there was no answer, `unexpected_response` if it did not come from BugMe.
 */
export type BugMeErrorCode = ErrorCode | "connection_failed" | "unexpected_response";

interface Details {
  status?: number | undefined;
  requestId?: string | undefined;
  cause?: unknown;
}

/** Every failed request throws this. Check `code` to decide what to do. */
export class BugMeError extends Error {
  override readonly name = "BugMeError";
  /** HTTP status, if there was an answer. */
  readonly status: number | undefined;
  /** Finds this request in the API logs. */
  readonly requestId: string | undefined;

  constructor(
    readonly code: BugMeErrorCode,
    message: string,
    { status, requestId, cause }: Details = {},
  ) {
    super(message, { cause });
    this.status = status;
    this.requestId = requestId;
  }
}
