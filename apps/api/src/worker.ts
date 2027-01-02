import { setTimeout as sleep } from "node:timers/promises";
import { connect } from "./db.js";
import { readWorkerEnv, readOrExit } from "./env.js";
import { fileNextReport } from "./file-reports.js";
import { createGitHubAppAuth } from "./github-auth.js";
import { createGitHub } from "./github.js";
import { logError, startSentry } from "./log.js";

const IDLE_MS = 1000;
const DATABASE_ERROR_MS = 5000;

const env = readOrExit(readWorkerEnv);
startSentry(env.sentryDsn);

const { github: credentials, githubApiUrl: apiUrl } = env;
const getToken =
  credentials.type === "app"
    ? createGitHubAppAuth({ ...credentials, apiUrl })
    : () => Promise.resolve(credentials.token);
const github = createGitHub({ getToken, apiUrl, publicApiUrl: env.publicApiUrl });
const db = connect(env.databaseUrl);

// Finishes the current job before stopping.
const stopping = new AbortController();
process.once("SIGINT", () => stopping.abort());
process.once("SIGTERM", () => stopping.abort());

console.log(`Worker: filing issues with a ${credentials.type === "app" ? "GitHub App" : "personal token"}`);
while (!stopping.signal.aborted) {
  let waitMs = 0;
  try {
    if (!(await fileNextReport(db, github))) waitMs = IDLE_MS;
  } catch (error) {
    logError(error, { source: "worker" });
    waitMs = DATABASE_ERROR_MS;
  }
  if (waitMs > 0) await sleep(waitMs, undefined, { signal: stopping.signal }).catch(() => undefined);
}
await db.end();
