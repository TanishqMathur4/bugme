import { randomUUID } from "node:crypto";
import {
  createReportSchema,
  ERROR_STATUS,
  type CreateReportResponse,
  type ErrorCode,
  type ErrorResponse,
} from "@bugme/shared";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { CreateIssue } from "./github.js";

interface AppOptions {
  allowedOrigins: string[];
  createIssue: CreateIssue;
  logError?: (entry: Record<string, unknown>) => void;
}

type AppEnv = { Variables: { requestId: string } };

// Room for the longest valid report, even when every character takes several bytes.
const MAX_BODY_BYTES = 256 * 1024;

export function createApp({
  allowedOrigins,
  createIssue,
  logError = (entry) => console.error(JSON.stringify(entry)),
}: AppOptions) {
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    c.set("requestId", randomUUID());
    await next();
  });

  // Answers preflight requests, and lets allowed sites read responses.
  app.use(
    "/v1/*",
    cors({
      origin: (origin) => (allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ["POST"],
      allowHeaders: ["Content-Type"],
      maxAge: 600,
    }),
  );

  // CORS only stops a site from reading the response. This stops the request itself.
  app.use("/v1/*", async (c, next) => {
    const origin = c.req.header("Origin");
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      const message = `Add ${origin} to ALLOWED_ORIGINS to accept reports from it.`;
      logError({ requestId: c.get("requestId"), code: "origin_not_allowed", message });
      return fail(c, "origin_not_allowed", message);
    }
    return next();
  });

  app.post(
    "/v1/reports",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => fail(c, "invalid_request", "The request body is too large."),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = JSON.parse(await c.req.text());
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return fail(c, "invalid_request", "The request body must be valid JSON.");
      }

      const parsed = createReportSchema.safeParse(body);
      if (!parsed.success) {
        const message = parsed.error.issues
          .map((issue) =>
            issue.path[0] === "context" ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
          )
          .join("; ");
        return fail(c, "invalid_request", message);
      }

      const id = `rep_${randomUUID()}`;
      await createIssue({ id, ...parsed.data });
      return c.json<CreateReportResponse>({ id }, 201);
    },
  );

  app.notFound((c) => fail(c, "not_found", "There is nothing at this address."));

  // The cause goes to the logs only. The browser gets a request ID to match it with.
  app.onError((error, c) => {
    logError({ requestId: c.get("requestId"), code: "internal_error", message: error.message });
    return fail(c, "internal_error", "The report could not be sent. Try again in a moment.");
  });

  return app;
}

function fail(c: Context, code: ErrorCode, message: string) {
  const requestId: string = c.get("requestId");
  return c.json<ErrorResponse>({ code, message, requestId }, ERROR_STATUS[code]);
}
