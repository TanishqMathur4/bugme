// Written out instead of inferred from a schema, so that the server SDK's types do not need Zod.
export const REPORT_STATUSES = ["pending", "open", "closed"] as const;

/** `pending` has no GitHub issue yet. `open` and `closed` follow the issue. */
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** A report as the API returns it to your server. */
export interface Report {
  id: string;
  status: ReportStatus;
  /** What the user typed. */
  message: string;
  /** Details the widget added, or null if it sent none. */
  context: {
    /** Page address without its query string or fragment. */
    url: string;
    userAgent: string;
    viewport: { width: number; height: number };
    /** Oldest first. */
    errors: {
      type: "error" | "unhandledrejection" | "console.error";
      message: string;
      stack?: string | undefined;
      time: string;
    }[];
  } | null;
  /** The GitHub issue, or null while the report is pending. */
  issue: { number: number; url: string } | null;
  /** Anyone with this link can see the image, so treat it as private. Null if there is none. Works for 90 days. */
  screenshotUrl: string | null;
  /** ISO 8601, in UTC. */
  createdAt: string;
}

/** Body of the `GET /v1/reports` response. */
export interface ListReportsResponse {
  /** Newest first. */
  data: Report[];
  /** Pass it as `cursor` to get the next page. Null on the last page. */
  nextCursor: string | null;
}
