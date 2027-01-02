import type { ListReportsResponse, Report, ReportStatus } from "@bugme/shared/stored-report";
import { request } from "./request.js";

export { BugMeError, type BugMeErrorCode } from "./error.js";
export type { ListReportsResponse, Report, ReportStatus };

export interface BugMeOptions {
  /** Secret key of your project, starting with sk_. Keep it on your server. */
  secretKey: string | undefined; // undefined too, so process.env values fit and get a clear error
  /** Address of the BugMe API, such as https://api.example.com. */
  apiUrl: string | undefined;
}

export interface ListReportsOptions {
  /** Only reports with this status. */
  status?: ReportStatus | undefined;
  /** Reports per page, from 1 to 100. 20 if left out. */
  limit?: number | undefined;
  /** The `nextCursor` of the page before. */
  cursor?: string | undefined;
}

/** Reads reports from the BugMe API. Failed requests are retried, then throw a `BugMeError`. */
export class BugMe {
  readonly reports: {
    /** One page of reports, newest first. */
    list(options?: ListReportsOptions): Promise<ListReportsResponse>;
    /** Every report, newest first. Fetches the next page when the loop gets there. */
    listAll(options?: ListReportsOptions): AsyncGenerator<Report, void, undefined>;
  };

  constructor({ secretKey, apiUrl }: BugMeOptions) {
    if (!secretKey?.startsWith("sk_")) throw new TypeError("BugMe: secretKey must be a key starting with sk_");
    if (!apiUrl || !URL.canParse(apiUrl)) {
      throw new TypeError("BugMe: apiUrl must be an address, such as https://api.example.com");
    }
    const baseUrl = apiUrl.replace(/\/+$/, "");

    const list = ({ status, limit, cursor }: ListReportsOptions = {}) => {
      const query = new URLSearchParams();
      if (status !== undefined) query.set("status", status);
      if (limit !== undefined) query.set("limit", String(limit));
      if (cursor !== undefined) query.set("cursor", cursor);
      return request<ListReportsResponse>(`${baseUrl}/v1/reports?${query}`, secretKey);
    };

    this.reports = {
      list,
      async *listAll(options = {}) {
        let cursor = options.cursor;
        do {
          const page = await list({ ...options, cursor });
          yield* page.data;
          cursor = page.nextCursor ?? undefined;
        } while (cursor !== undefined);
      },
    };
  }
}
