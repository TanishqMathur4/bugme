import * as Sentry from "@sentry/node";

type Fields = Record<string, unknown>;

/** Turns on Sentry. Without a DSN, errors go to the logs only. */
export function startSentry(dsn: string | undefined): void {
  if (!dsn) return;
  Sentry.init({
    dsn,
    // Sentry collects all of this by default, which would copy visitors' reports to it.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
    },
  });
}

export function logInfo(event: string, fields: Fields = {}): void {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
}

/** Writes the error to the logs, and to Sentry if it is on. */
export function logError(error: unknown, fields: Fields = {}): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ time: new Date().toISOString(), event: "error", message, ...fields }));
  Sentry.captureException(error, { extra: fields });
}
