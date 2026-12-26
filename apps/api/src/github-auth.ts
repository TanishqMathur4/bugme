import { createSign } from "node:crypto";
import type { Repo } from "./store.js";

export type GetToken = (repo: Repo) => Promise<string>;

interface GitHubAppOptions {
  appId: string;
  privateKey: string;
  apiUrl: string;
  fetch?: typeof fetch;
}

const TIMEOUT_MS = 10_000;
/** Replace a token this long before it expires. */
const EXPIRY_MARGIN_MS = 5 * 60_000;

/** Gets short-lived tokens that can only write issues in the one repo they are for. */
export function createGitHubAppAuth({ appId, privateKey, apiUrl, fetch: send = fetch }: GitHubAppOptions): GetToken {
  const cache = new Map<string, { token: string; expiresAt: number }>();

  const request = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    const response = await send(`${apiUrl}${path}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${appJwt(appId, privateKey)}`,
        "User-Agent": "bugme-api",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const hint = response.status === 404 ? " Is the GitHub App installed on this repo?" : "";
      throw new Error(`GitHub App sign-in failed at ${path} with ${response.status}.${hint}`);
    }
    return response.json();
  };

  return async ({ owner, repo }) => {
    const name = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const cached = cache.get(name);
    if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return cached.token;

    const installation = (await request(`/repos/${name}/installation`)) as { id: number };
    const { token, expires_at } = (await request(`/app/installations/${installation.id}/access_tokens`, {
      method: "POST",
      body: JSON.stringify({ repositories: [repo], permissions: { issues: "write" } }),
    })) as { token: string; expires_at: string };
    cache.set(name, { token, expiresAt: Date.parse(expires_at) });
    return token;
  };
}

/** Proves to GitHub that we hold the app's private key. */
function appJwt(appId: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  // Starts a minute ago in case this clock runs ahead of GitHub's. The limit is 10 minutes.
  const content = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: appId })}`;
  return `${content}.${createSign("RSA-SHA256").update(content).sign(privateKey, "base64url")}`;
}
