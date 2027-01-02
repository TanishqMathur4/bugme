import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createApp } from "./app.js";
import { connect } from "./db.js";
import { readApiEnv, readOrExit } from "./env.js";
import { LatencyRecorder } from "./latency.js";
import { logInfo, startSentry } from "./log.js";
import { createStorage } from "./storage.js";

const env = readOrExit(readApiEnv);
startSentry(env.sentryDsn);

const db = connect(env.databaseUrl);
const reportLatency = new LatencyRecorder();
const app = createApp({
  db,
  storage: createStorage(env.storage),
  publicApiUrl: env.publicApiUrl,
  webhookSecret: env.webhookSecret,
  reportLatency,
  // The direct connection. Behind a proxy this is the proxy's address, so change it before deploying.
  clientIp: (c) => getConnInfo(c).remote.address ?? "unknown",
});

const logLatency = setInterval(() => {
  const summary = reportLatency.flush();
  if (summary) logInfo("report_latency", summary);
}, 60_000);

const server = serve({ fetch: app.fetch, hostname: env.host, port: env.port }, () => {
  console.log(`API: http://localhost:${env.port}`);
});

const stop = () => {
  clearInterval(logLatency);
  server.close(() => void db.end());
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
