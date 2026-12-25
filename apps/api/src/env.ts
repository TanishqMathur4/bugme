export interface Env {
  githubToken: string;
  githubOwner: string;
  githubRepo: string;
  allowedOrigins: string[];
  port: number;
}

/** Reads settings, or throws one error listing every problem. Never includes values of secrets. */
export function readEnv(source: Record<string, string | undefined>): Env {
  const problems: string[] = [];

  const required = (name: string): string => {
    const value = source[name]?.trim() ?? "";
    if (value === "") problems.push(`${name} is missing`);
    return value;
  };

  const githubToken = required("GITHUB_TOKEN");
  const githubOwner = required("GITHUB_OWNER");
  const githubRepo = required("GITHUB_REPO");

  const allowedOrigins = required("ALLOWED_ORIGINS")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "");
  for (const origin of allowedOrigins) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      problems.push(`ALLOWED_ORIGINS has "${origin}", which should look like https://example.com`);
    }
  }

  const port = Number(source.PORT?.trim() || "8787");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problems.push("PORT must be a number from 1 to 65535");
  }

  if (problems.length > 0) {
    throw new Error(
      `Check apps/api/.env (copy .env.example if you have not yet):\n- ${problems.join("\n- ")}`,
    );
  }
  return { githubToken, githubOwner, githubRepo, allowedOrigins, port };
}
