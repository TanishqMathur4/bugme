import { randomUUID } from "node:crypto";
import {
  createReportSchema,
  ERROR_STATUS,
  type ConfigResponse,
  type CreateReportResponse,
  type ErrorCode,
  type ErrorResponse,
} from "@bugme/shared";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import type { Database } from "./db.js";
import { LatencyRecorder } from "./latency.js";
import { logError, logInfo } from "./log.js";
import { RateLimiter } from "./rate-limit.js";
import type { Storage } from "./storage.js";
import {
  applyIssueState,
  completeScreenshot,
  createReport,
  findProjectByPublicKey,
  findReportByScreenshotToken,
  type Project,
} from "./store.js";
import { isValidSignature, issueEventSchema } from "./webhook.js";

interface AppOptions {
  db: Database;
  storage: Storage;
  /** Without a secret, the webhook route is off. */
  webhookSecret?: string | undefined;
  clientIp?: (c: Context) => string;
  /** Requests allowed per minute. */
  limits?: { reportsPerIp: number; reportsPerProject: number; configPerIp: number; screenshotsPerIp: number };
  reportLatency?: LatencyRecorder;
}

type AppEnv = { Variables: { requestId: string; project: Project } };

// Room for the longest valid report, even when every character takes several bytes.
const MAX_REPORT_BYTES = 256 * 1024;
const MAX_WEBHOOK_BYTES = 1024 * 1024;
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

export function createApp({
  db,
  storage,
  webhookSecret,
  clientIp = () => "unknown",
  limits = { reportsPerIp: 20, reportsPerProject: 100, configPerIp: 300, screenshotsPerIp: 60 },
  reportLatency = new LatencyRecorder(),
}: AppOptions) {
  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    const started = performance.now();
    const requestId = randomUUID();
    c.set("requestId", requestId);
    await next();
    c.header("X-Request-Id", requestId);

    const durationMs = performance.now() - started;
    const { method } = c.req;
    // The token in a screenshot link is a secret, so it stays out of the logs.
    const path = c.req.path.replace(/^(\/v1\/screenshots\/).+/, "$1:token");
    if (method === "POST" && path === "/v1/reports") reportLatency.add(durationMs);
    logInfo("request", { requestId, method, path, status: c.res.status, durationMs: Math.round(durationMs) });
  });

  // A preflight request has no project key, so any site may ask. The project's own list of
  // origins is checked on the real request, where the error can say which origin to add.
  app.use(
    "/v1/*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST"],
      allowHeaders: ["Authorization", "Content-Type", "Idempotency-Key"],
      exposeHeaders: ["Retry-After", "X-Request-Id"],
      maxAge: 600,
    }),
  );

  const limitByIp = (perMinute: number) => {
    const limiter = new RateLimiter(perMinute);
    return createMiddleware<AppEnv>(async (c, next) => {
      const wait = limiter.hit(clientIp(c));
      return wait > 0 ? tooMany(c, wait) : next();
    });
  };

  const requirePublicKey = createMiddleware<AppEnv>(async (c, next) => {
    const key = /^Bearer (\S+)$/.exec(c.req.header("Authorization") ?? "")?.[1];
    const project = key ? await findProjectByPublicKey(db, key) : undefined;
    if (!project) {
      return fail(c, "invalid_key", "Check projectKey. It should be an active public key, starting with pk_.");
    }
    const origin = c.req.header("Origin");
    if (origin !== undefined && !project.allowedOrigins.includes(origin)) {
      return fail(c, "origin_not_allowed", `Add ${origin} to the project's allowed origins.`);
    }
    c.set("project", project);
    return next();
  });

  app.get("/v1/config", limitByIp(limits.configPerIp), requirePublicKey, (c) =>
    c.json<ConfigResponse>({ enabled: c.get("project").enabled }),
  );

  const projectLimiter = new RateLimiter(limits.reportsPerProject);

  app.post(
    "/v1/reports",
    limitByIp(limits.reportsPerIp),
    requirePublicKey,
    limitBody(MAX_REPORT_BYTES),
    async (c) => {
      const project = c.get("project");
      if (!project.enabled) {
        return fail(c, "project_disabled", "This project is not accepting reports.");
      }
      const wait = projectLimiter.hit(project.id);
      if (wait > 0) return tooMany(c, wait);

      const idempotencyKey = c.req.header("Idempotency-Key") ?? "";
      if (idempotencyKey === "" || idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
        const message = `Send an Idempotency-Key header of 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`;
        return fail(c, "invalid_request", message);
      }

      const body = parseJson(await c.req.text());
      if (body === undefined) {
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

      const report = await createReport(db, project.id, idempotencyKey, parsed.data);
      const { id } = report;
      // A new signature each time, in case the first answer was lost and its upload has expired.
      const upload = report.awaitsScreenshot ? { upload: await storage.createUpload(id) } : {};
      return c.json<CreateReportResponse>({ id, ...upload }, report.created ? 201 : 200);
    },
  );

  app.post("/v1/reports/:id/complete", limitByIp(limits.reportsPerIp), requirePublicKey, async (c) => {
    const found = await completeScreenshot(db, c.get("project").id, c.req.param("id"));
    return found ? c.body(null, 204) : fail(c, "not_found", "No report with this ID is waiting for a screenshot.");
  });

  // Linked from the GitHub issue, so there is no key. The token can't be guessed.
  app.get("/v1/screenshots/:token", limitByIp(limits.screenshotsPerIp), async (c) => {
    const reportId = await findReportByScreenshotToken(db, c.req.param("token"));
    if (!reportId) return fail(c, "not_found", "There is no screenshot at this address.");
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    return c.redirect(await storage.createDownloadUrl(reportId));
  });

  if (webhookSecret) {
    app.post("/webhooks/github", limitBody(MAX_WEBHOOK_BYTES), async (c) => {
      const body = await c.req.text();
      if (!isValidSignature(webhookSecret, body, c.req.header("X-Hub-Signature-256"))) {
        return fail(c, "invalid_signature", "The signature does not match the webhook secret.");
      }
      const deliveryId = c.req.header("X-GitHub-Delivery");
      if (c.req.header("X-GitHub-Event") !== "issues" || !deliveryId) return c.body(null, 204);

      const event = issueEventSchema.safeParse(parseJson(body));
      if (!event.success) {
        return fail(c, "invalid_request", "Set the webhook's content type to application/json.");
      }
      const { issue, repository } = event.data;
      const repo = { owner: repository.owner.login, repo: repository.name };
      await applyIssueState(db, deliveryId, repo, issue.number, issue.state);
      return c.body(null, 204);
    });
  }

  app.notFound((c) => fail(c, "not_found", "There is nothing at this address."));

  // The cause goes to the logs only. The browser gets a request ID to match it with.
  app.onError((error, c) => {
    logError(error, { requestId: c.get("requestId") });
    return fail(c, "internal_error", "Something went wrong on our side. Try again in a moment.");
  });

  return app;
}

function limitBody(maxSize: number) {
  return bodyLimit({
    maxSize,
    onError: (c) => fail(c, "invalid_request", "The request body is too large."),
  });
}

/** The parsed value, or undefined if the text is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function tooMany(c: Context, seconds: number) {
  c.header("Retry-After", String(seconds));
  return fail(c, "rate_limited", `Too many requests. Try again in ${seconds} seconds.`);
}

function fail(c: Context, code: ErrorCode, message: string) {
  const requestId: string = c.get("requestId");
  return c.json<ErrorResponse>({ code, message, requestId }, ERROR_STATUS[code]);
}
