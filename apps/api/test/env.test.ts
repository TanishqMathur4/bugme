import { expect, test } from "vitest";
import { readEnv } from "../src/env.js";

const valid = {
  GITHUB_TOKEN: "secret-token",
  GITHUB_OWNER: "octocat",
  GITHUB_REPO: "bugme-test",
  ALLOWED_ORIGINS: "http://localhost:5173, https://example.com",
};

test("reads settings and defaults the port", () => {
  expect(readEnv(valid)).toEqual({
    githubToken: "secret-token",
    githubOwner: "octocat",
    githubRepo: "bugme-test",
    allowedOrigins: ["http://localhost:5173", "https://example.com"],
    port: 8787,
  });
});

test("names every missing setting", () => {
  expect(() => readEnv({})).toThrow(
    /GITHUB_TOKEN[^]*GITHUB_OWNER[^]*GITHUB_REPO[^]*ALLOWED_ORIGINS/,
  );
});

test("rejects a bad origin without printing the token", () => {
  let message = "";
  try {
    readEnv({ ...valid, ALLOWED_ORIGINS: "http://localhost:5173/" });
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain("ALLOWED_ORIGINS");
  expect(message).not.toContain("secret-token");
});
