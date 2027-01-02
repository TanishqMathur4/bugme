import { createReportSchema, type CreateReportRequest } from "@bugme/shared";
import { expect, type Page } from "@playwright/test";

export const API = "http://localhost:8787";
export const STORAGE = "http://localhost:7070/test-bucket";
const ANSWER_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, Authorization" };

interface FakeApi {
  /** Status for each report in turn. The last one repeats. */
  statuses?: number[];
  uploadStatus?: number;
  config?: { status?: number; json: object };
}

/** Answers in place of the API and S3, and checks each report against the API's own schema. */
export async function fakeApi(page: Page, { statuses = [201], uploadStatus = 204, config }: FakeApi = {}) {
  const reports: CreateReportRequest[] = [];
  const keys: (string | undefined)[] = [];
  /** What happened to screenshots, in order. */
  const steps: string[] = [];
  const uploads: Buffer[] = [];

  await page.route(`${API}/v1/config`, (route) =>
    route.fulfill({ headers: ANSWER_HEADERS, ...(config ?? { json: { enabled: true } }) }),
  );
  await page.route(`${API}/v1/reports`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: ANSWER_HEADERS });
    expect(request.headers().authorization).toBe("Bearer pk_test_demo");
    const report = createReportSchema.parse(request.postDataJSON());
    reports.push(report);
    keys.push(request.headers()["idempotency-key"]);
    const status = statuses[Math.min(reports.length, statuses.length) - 1] ?? 201;
    const upload = { url: STORAGE, fields: { key: "screenshots/rep_test.jpg", Policy: "signed" } };
    const json = { id: "rep_test", ...(report.screenshot ? { upload } : {}) };
    return route.fulfill({ status, headers: ANSWER_HEADERS, json });
  });
  await page.route(STORAGE, (route) => {
    steps.push("upload");
    uploads.push(route.request().postDataBuffer() ?? Buffer.from(""));
    return route.fulfill({ status: uploadStatus, headers: ANSWER_HEADERS });
  });
  await page.route(`${API}/v1/reports/rep_test/complete`, (route) => {
    if (route.request().method() === "POST") steps.push("complete");
    return route.fulfill({ status: 204, headers: ANSWER_HEADERS });
  });
  return { reports, keys, steps, uploads };
}
