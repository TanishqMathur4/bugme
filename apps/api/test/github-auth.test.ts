import { createVerify, generateKeyPairSync } from "node:crypto";
import { expect, test, vi } from "vitest";
import { createGitHubAppAuth } from "../src/github-auth.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const repo = { owner: "octocat", repo: "test" };

function setup(expiresInMinutes: number) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
    String(url).endsWith("/installation")
      ? Response.json({ id: 99 })
      : Response.json({
          token: "short-lived",
          expires_at: new Date(Date.now() + expiresInMinutes * 60_000).toISOString(),
        }),
  );
  const getToken = createGitHubAppAuth({ appId: "123", privateKey, apiUrl: "https://api.test", fetch });
  return { fetch, getToken };
}

test("asks for a token that can only write issues in one repo, then reuses it", async () => {
  const { fetch, getToken } = setup(60);
  expect(await getToken(repo)).toBe("short-lived");
  expect(await getToken(repo)).toBe("short-lived");
  expect(fetch).toHaveBeenCalledTimes(2);

  const [url, init] = fetch.mock.calls[1] ?? [];
  expect(url).toBe("https://api.test/app/installations/99/access_tokens");
  expect(JSON.parse(String(init?.body))).toEqual({ repositories: ["test"], permissions: { issues: "write" } });

  const jwt = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "") ?? "";
  const [header, payload, signature] = jwt.split(".");
  const isSigned = createVerify("RSA-SHA256")
    .update(`${header}.${payload}`)
    .verify(publicKey, signature ?? "", "base64url");
  expect(isSigned).toBe(true);
  expect(JSON.parse(Buffer.from(payload ?? "", "base64url").toString())).toMatchObject({ iss: "123" });
});

test("replaces a token that is about to expire", async () => {
  const { fetch, getToken } = setup(1);
  await getToken(repo);
  await getToken(repo);
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("explains a missing installation", async () => {
  const getToken = createGitHubAppAuth({
    appId: "123",
    privateKey,
    apiUrl: "https://api.test",
    fetch: async () => new Response("", { status: 404 }),
  });
  await expect(getToken(repo)).rejects.toThrow("installed on this repo");
});
