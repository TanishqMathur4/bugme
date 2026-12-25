import type { CreateReportRequest, CreateReportResponse } from "@bugme/shared";

// Longer than the API waits for GitHub, so its own error arrives first.
const TIMEOUT_MS = 15_000;

/** Sends the report and returns its ID, or throws. */
export async function sendReport(apiUrl: string, report: CreateReportRequest): Promise<string> {
  const response = await fetch(`${apiUrl.replace(/\/+$/, "")}/v1/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(report),
    credentials: "omit",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`BugMe API answered ${response.status}`);
  const { id } = (await response.json()) as CreateReportResponse;
  return id;
}
