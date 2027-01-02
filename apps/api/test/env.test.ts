import { expect, test } from "vitest";
import { readApiEnv, readDemoRepo, readStorageOptions, readWorkerEnv } from "../src/env.js";

test("the API needs no settings, and listens on this machine only", () => {
  expect(readApiEnv({})).toMatchObject({ host: "127.0.0.1", port: 8787, webhookSecret: undefined });
  expect(() => readApiEnv({ PORT: "abc" })).toThrow("PORT");
});

test("uses the local storage unless a bucket is set", () => {
  expect(readStorageOptions({})).toMatchObject({ local: true, endpoint: "http://localhost:7070" });
  const aws = readStorageOptions({ S3_BUCKET: "shots", S3_REGION: "eu-west-1" });
  expect(aws).toEqual({ bucket: "shots", region: "eu-west-1", endpoint: undefined, local: false });
  expect(() => readStorageOptions({ S3_BUCKET: "shots" })).toThrow("S3_REGION");
});

test("the worker uses the GitHub App when it is set up, otherwise the token", () => {
  const pem = "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\n";
  const app = { GITHUB_APP_ID: "1", GITHUB_APP_PRIVATE_KEY: Buffer.from(pem).toString("base64") };
  expect(readWorkerEnv({ ...app, GITHUB_TOKEN: "t" }).github).toEqual({ type: "app", appId: "1", privateKey: pem });
  expect(readWorkerEnv({ GITHUB_APP_ID: "", GITHUB_TOKEN: "t" }).github).toEqual({ type: "token", token: "t" });
});

test("explains missing or wrong settings without printing secrets", () => {
  expect(() => readWorkerEnv({})).toThrow("GITHUB_TOKEN");
  expect(() => readWorkerEnv({ GITHUB_APP_ID: "1" })).toThrow("together");
  expect(() => readDemoRepo({ GITHUB_OWNER: "octocat" })).toThrow("GITHUB_REPO");
  let message = "";
  try {
    readWorkerEnv({ GITHUB_APP_ID: "1", GITHUB_APP_PRIVATE_KEY: "my-secret-value" });
  } catch (error) {
    message = String(error);
  }
  expect(message).toContain("GITHUB_APP_PRIVATE_KEY");
  expect(message).not.toContain("my-secret-value");
});
