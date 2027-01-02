/** Codes the API returns, with their HTTP status. */
export const ERROR_STATUS = {
  invalid_key: 401,
  invalid_signature: 401,
  origin_not_allowed: 403,
  missing_scope: 403,
  project_disabled: 403,
  not_found: 404,
  invalid_request: 422,
  rate_limited: 429,
  internal_error: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ErrorResponse {
  code: ErrorCode;
  /** Says what to fix. Never holds a secret. */
  message: string;
  /** Matches the `requestId` in the API logs. */
  requestId: string;
}
