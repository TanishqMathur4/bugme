import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { StorageOptions } from "./storage.js";

type Source = Record<string, string | undefined>;

// The database that docker-compose.yml starts.
const LOCAL_DATABASE_URL = "postgres://bugme:bugme@localhost:5433/bugme";
// The storage it starts, in place of S3. Not secret: it only listens on your machine.
const LOCAL_STORAGE = {
  bucket: "bugme-screenshots",
  region: "us-east-1",
  credentials: { accessKeyId: "bugme", secretAccessKey: "bugme-local" },
  local: true,
};

/** Loads apps/api/.env if it exists. Works from src/ and dist/, whatever folder the command runs in. */
function loadEnvFile(): void {
  const file = fileURLToPath(new URL("../.env", import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
}

/** Reads settings when a process starts, or stops it with a message about what to fix. */
export function readOrExit<T>(read: (source: Source) => T): T {
  loadEnvFile();
  try {
    return read(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

export function readDatabaseUrl(source: Source): string {
  return optional(source, "DATABASE_URL") ?? LOCAL_DATABASE_URL;
}

/** Uses your bucket if S3_BUCKET is set, otherwise the local stand-in. */
export function readStorageOptions(source: Source): StorageOptions {
  const endpoint = optional(source, "S3_ENDPOINT");
  const bucket = optional(source, "S3_BUCKET");
  if (!bucket) return { ...LOCAL_STORAGE, endpoint: endpoint ?? "http://localhost:7070" };
  const region = optional(source, "S3_REGION");
  if (!region) throw invalid(["S3_REGION must name the region of S3_BUCKET, such as us-east-1"]);
  return { bucket, region, endpoint, local: false };
}

export function readApiEnv(source: Source) {
  const port = Number(optional(source, "PORT") ?? "8787");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw invalid(["PORT must be a number from 1 to 65535"]);
  }
  return {
    databaseUrl: readDatabaseUrl(source),
    storage: readStorageOptions(source),
    webhookSecret: optional(source, "GITHUB_WEBHOOK_SECRET"),
    publicApiUrl: readPublicApiUrl(source),
    sentryDsn: optional(source, "SENTRY_DSN"),
    // Only this machine can connect unless HOST says otherwise.
    host: optional(source, "HOST") ?? "127.0.0.1",
    port,
  };
}

export type GitHubCredentials =
  | { type: "app"; appId: string; privateKey: string }
  | { type: "token"; token: string };

export function readWorkerEnv(source: Source) {
  return {
    databaseUrl: readDatabaseUrl(source),
    sentryDsn: optional(source, "SENTRY_DSN"),
    githubApiUrl: optional(source, "GITHUB_API_URL") ?? "https://api.github.com",
    publicApiUrl: readPublicApiUrl(source),
    github: readGitHubCredentials(source),
  };
}

/** Where people who open an issue can reach the API. Screenshot links start with it. */
function readPublicApiUrl(source: Source): string {
  return (optional(source, "PUBLIC_API_URL") ?? "http://localhost:8787").replace(/\/+$/, "");
}

function readGitHubCredentials(source: Source): GitHubCredentials {
  const appId = optional(source, "GITHUB_APP_ID");
  const key = optional(source, "GITHUB_APP_PRIVATE_KEY");
  if (appId && key) {
    const privateKey = key.includes("BEGIN") ? key : Buffer.from(key, "base64").toString("utf8");
    if (!privateKey.includes("PRIVATE KEY")) {
      throw invalid(["GITHUB_APP_PRIVATE_KEY is not a private key. See .env.example for how to make it"]);
    }
    return { type: "app", appId, privateKey };
  }
  if (appId || key) throw invalid(["GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY must be set together"]);

  const token = optional(source, "GITHUB_TOKEN");
  if (!token) throw invalid(["Set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY, or GITHUB_TOKEN"]);
  return { type: "token", token };
}

export function readDemoRepo(source: Source): { owner: string; repo: string } {
  const owner = optional(source, "GITHUB_OWNER");
  const repo = optional(source, "GITHUB_REPO");
  if (!owner || !repo) throw invalid(["GITHUB_OWNER and GITHUB_REPO must name your test repo"]);
  return { owner, repo };
}

function optional(source: Source, name: string): string | undefined {
  return source[name]?.trim() || undefined;
}

/** Names settings but never includes their values, which may be secret. */
function invalid(problems: string[]): Error {
  return new Error(
    `Check apps/api/.env (copy .env.example if you have not yet):\n- ${problems.join("\n- ")}`,
  );
}
