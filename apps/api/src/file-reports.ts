import type { Database } from "./db.js";
import type { GitHub } from "./github.js";
import { logError, logInfo } from "./log.js";
import { claimJob, completeJob, retryJobLater } from "./store.js";

const FIRST_DELAY_SECONDS = 5;
const MAX_DELAY_SECONDS = 60 * 60;

/** Files the next report as a GitHub issue. Returns false if none was due. */
export async function fileNextReport(db: Database, github: GitHub): Promise<boolean> {
  const job = await claimJob(db);
  if (!job) return false;

  const { report, repo, attempts } = job;
  try {
    const existing = attempts > 1 ? await github.findIssue(repo, report) : undefined;
    const issueNumber = existing ?? (await github.createIssue(repo, report));
    await completeJob(db, job, issueNumber);
    logInfo("issue_filed", { reportId: report.id, issueNumber, attempts });
  } catch (error) {
    // Never gives up, so a report is not lost while GitHub is down or access is being fixed.
    const delaySeconds = retryDelay(attempts);
    logError(error, { reportId: report.id, attempts, retryInSeconds: Math.round(delaySeconds) });
    await retryJobLater(db, job, error instanceof Error ? error.message : String(error), delaySeconds);
  }
  return true;
}

/** Doubles each time up to an hour. Randomness spreads out jobs that failed together. */
export function retryDelay(attempts: number, random = Math.random()): number {
  const delay = Math.min(MAX_DELAY_SECONDS, FIRST_DELAY_SECONDS * 2 ** (attempts - 1));
  return delay * (0.5 + random / 2);
}
