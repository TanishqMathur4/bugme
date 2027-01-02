import { randomUUID } from "node:crypto";
import { MAX_SCREENSHOT_BYTES, type ScreenshotUpload } from "@bugme/shared";
import { beforeAll, expect, test } from "vitest";
import { readStorageOptions } from "../src/env.js";
import { createStorage, prepareBucket } from "../src/storage.js";

const options = readStorageOptions({ S3_ENDPOINT: process.env.TEST_S3_ENDPOINT });
const storage = createStorage(options);
const newId = () => `rep_${randomUUID()}`;

beforeAll(async () => {
  try {
    await prepareBucket(options);
  } catch (error) {
    throw new Error("These tests need the local S3. Run: docker compose up -d s3", { cause: error });
  }
});

async function upload({ url, fields }: ScreenshotUpload, content: string | Uint8Array<ArrayBuffer>) {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  body.append("file", new Blob([content]));
  // Browsers end the form with a line break. Node does not, and the local S3 then refuses it.
  const form = new Response(body);
  return fetch(url, {
    method: "POST",
    body: new Blob([await form.arrayBuffer(), "\r\n"]),
    headers: { "Content-Type": form.headers.get("Content-Type") ?? "", Origin: "https://shop.example" },
  });
}

test("an uploaded image can be read through a signed link only", async () => {
  const id = newId();
  const signed = await storage.createUpload(id);
  const response = await upload(signed, "image");
  expect(response.ok).toBe(true);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBeTruthy();

  const link = await storage.createDownloadUrl(id);
  const image = await fetch(link);
  expect(await image.text()).toBe("image");
  expect(image.headers.get("Content-Type")).toBe("image/jpeg");
  const unsigned = await fetch(link.split("?", 1)[0] ?? "");
  expect(unsigned.status).toBe(403);
});

test("accepts the largest image, and refuses one that is larger or empty", async () => {
  const largest = new Uint8Array(MAX_SCREENSHOT_BYTES);
  expect((await upload(await storage.createUpload(newId()), largest)).ok).toBe(true);
  const larger = new Uint8Array(MAX_SCREENSHOT_BYTES + 1);
  expect((await upload(await storage.createUpload(newId()), larger)).status).toBe(400);
  expect((await upload(await storage.createUpload(newId()), "")).status).toBe(400);
});

test("refuses another type, another file name and a changed policy", async () => {
  const signed = await storage.createUpload(newId());
  const withFields = (fields: Record<string, string>) => ({ ...signed, fields: { ...signed.fields, ...fields } });
  for (const changed of [{ "Content-Type": "text/html" }, { key: "screenshots/other.jpg" }, { Policy: btoa("{}") }]) {
    const response = await upload(withFields(changed), "image");
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  }
});

test("an upload expires after 5 minutes", async () => {
  const { fields } = await storage.createUpload(newId());
  const policy = JSON.parse(atob(fields.Policy ?? "")) as { expiration: string };
  const minutes = (Date.parse(policy.expiration) - Date.now()) / 60_000;
  expect(minutes).toBeGreaterThan(4);
  expect(minutes).toBeLessThanOrEqual(5);
});
