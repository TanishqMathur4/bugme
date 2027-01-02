import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { CreateReportRequest, ReportContext } from "@bugme/shared";
import type { Database } from "./db.js";

export interface Project {
  id: string;
  allowedOrigins: string[];
  enabled: boolean;
}

export interface Repo {
  owner: string;
  repo: string;
}

export interface Job {
  id: string;
  /** Counts this attempt too, so the first is 1. */
  attempts: number;
  repo: Repo;
  report: { id: string; message: string; context?: ReportContext | undefined; createdAt: Date; screenshotToken?: string | undefined };
}

/** How long a worker has to finish a job before another one may take it. */
const LEASE_SECONDS = 60;
/** File the report without its screenshot if that has not arrived by then. */
const SCREENSHOT_WAIT_SECONDS = 60;

/** Keys are long and random, so a plain hash is enough to protect them. */
export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export async function findProjectByPublicKey(db: Database, key: string): Promise<Project | undefined> {
  const { rows } = await db.query<Project>(
    `SELECT p.id, p.allowed_origins AS "allowedOrigins", p.enabled
     FROM api_keys k JOIN projects p ON p.id = k.project_id
     WHERE k.key_hash = $1 AND k.type = 'public' AND k.revoked_at IS NULL`,
    [hashKey(key)],
  );
  return rows[0];
}

/** Saves a report and its job together. A repeated idempotency key returns the first report. */
export async function createReport(
  db: Database,
  projectId: string,
  idempotencyKey: string,
  { message, context, screenshot = false }: CreateReportRequest,
): Promise<{ id: string; created: boolean; awaitsScreenshot: boolean }> {
  const inserted = await db.query<{ id: string }>(
    `WITH new_report AS (
       INSERT INTO reports (id, project_id, idempotency_key, message, context, screenshot_token)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (project_id, idempotency_key) DO NOTHING
       RETURNING id
     ), new_job AS (
       INSERT INTO jobs (report_id, run_at)
       SELECT id, now() + make_interval(secs => $7) FROM new_report
     )
     SELECT id FROM new_report`,
    [
      `rep_${randomUUID()}`,
      projectId,
      idempotencyKey,
      message,
      context ? JSON.stringify(context) : null,
      screenshot ? randomBytes(32).toString("base64url") : null,
      screenshot ? SCREENSHOT_WAIT_SECONDS : 0,
    ],
  );
  if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true, awaitsScreenshot: screenshot };

  const existing = await db.query<{ id: string; awaitsScreenshot: boolean }>(
    `SELECT id, screenshot_token IS NOT NULL AND NOT screenshot_uploaded AND status = 'pending'
       AS "awaitsScreenshot"
     FROM reports WHERE project_id = $1 AND idempotency_key = $2`,
    [projectId, idempotencyKey],
  );
  if (!existing.rows[0]) throw new Error("The report was neither created nor found");
  return { ...existing.rows[0], created: false };
}

/** Records that the image is in storage and lets the worker start. False if there is no such report. */
export async function completeScreenshot(db: Database, projectId: string, reportId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `WITH report AS (
       UPDATE reports SET screenshot_uploaded = true
       WHERE id = $1 AND project_id = $2 AND screenshot_token IS NOT NULL
       RETURNING id
     ), job AS (
       -- After a first attempt, run_at is a lease or a retry delay, so leave it alone.
       UPDATE jobs SET run_at = now() FROM report WHERE report_id = report.id AND attempts = 0
     )
     SELECT id FROM report`,
    [reportId, projectId],
  );
  return rowCount === 1;
}

/** The report whose uploaded screenshot this token opens. */
export async function findReportByScreenshotToken(db: Database, token: string): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM reports WHERE screenshot_token = $1 AND screenshot_uploaded",
    [token],
  );
  return rows[0]?.id;
}

/**
 * Takes the next due job, skipping any that another worker is taking right now.
 * Moving run_at forward is the lease: if this worker dies, the job comes back by itself.
 */
export async function claimJob(db: Database): Promise<Job | undefined> {
  const { rows } = await db.query(
    `WITH next AS MATERIALIZED (
       SELECT id FROM jobs WHERE run_at <= now()
       ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     UPDATE jobs j
     SET attempts = j.attempts + 1, run_at = now() + make_interval(secs => $1)
     FROM next, reports r, projects p
     WHERE j.id = next.id AND r.id = j.report_id AND p.id = r.project_id
     RETURNING j.id, j.attempts, p.github_owner, p.github_repo,
       r.id AS report_id, r.message, r.context, r.created_at,
       CASE WHEN r.screenshot_uploaded THEN r.screenshot_token END AS screenshot_token`,
    [LEASE_SECONDS],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    id: row.id,
    attempts: row.attempts,
    repo: { owner: row.github_owner, repo: row.github_repo },
    report: {
      id: row.report_id,
      message: row.message,
      createdAt: row.created_at,
      context: row.context ?? undefined,
      screenshotToken: row.screenshot_token ?? undefined,
    },
  };
}

export async function completeJob(db: Database, job: Job, issueNumber: number): Promise<void> {
  await db.query(
    `WITH finished AS (DELETE FROM jobs WHERE id = $1)
     UPDATE reports SET status = 'open', issue_number = $3 WHERE id = $2 AND status = 'pending'`,
    [job.id, job.report.id, issueNumber],
  );
}

export async function retryJobLater(db: Database, job: Job, error: string, delaySeconds: number) {
  await db.query(
    "UPDATE jobs SET last_error = $2, run_at = now() + make_interval(secs => $3) WHERE id = $1",
    [job.id, error, delaySeconds],
  );
}

/** Copies an issue's state to its report, unless this delivery was already handled. */
export async function applyIssueState(
  db: Database,
  deliveryId: string,
  { owner, repo }: Repo,
  issueNumber: number,
  state: "open" | "closed",
): Promise<void> {
  await db.query(
    `WITH delivery AS (
       INSERT INTO webhook_deliveries (delivery_id) VALUES ($1)
       ON CONFLICT DO NOTHING RETURNING delivery_id
     )
     UPDATE reports r SET status = $5
     FROM projects p, delivery
     WHERE p.id = r.project_id AND r.issue_number = $4
       AND lower(p.github_owner) = lower($2) AND lower(p.github_repo) = lower($3)`,
    [deliveryId, owner, repo, issueNumber, state],
  );
}
