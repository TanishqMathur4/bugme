import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { readEnv, type Env } from "./env.js";
import { createGitHubIssues } from "./github.js";

// Works from both src/ and dist/, whatever folder the command runs in.
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

let env: Env;
try {
  env = readEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const app = createApp({
  allowedOrigins: env.allowedOrigins,
  createIssue: createGitHubIssues({
    token: env.githubToken,
    owner: env.githubOwner,
    repo: env.githubRepo,
  }),
});

// Reports need no key yet, so only this machine can reach the API.
serve({ fetch: app.fetch, hostname: "127.0.0.1", port: env.port }, () => {
  console.log(`API: http://localhost:${env.port} (issues go to ${env.githubOwner}/${env.githubRepo})`);
});
