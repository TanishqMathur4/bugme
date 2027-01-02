import { z } from "zod";
import {
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_ERROR_STACK_LENGTH,
  MAX_ERRORS,
  MAX_MESSAGE_LENGTH,
  MAX_URL_LENGTH,
  MAX_USER_AGENT_LENGTH,
} from "./limits.js";

/** Text that Postgres can store: no null characters, and no halves of split emoji. */
const text = (options?: { error: string }) =>
  z
    .string(options)
    .overwrite((value) => value.replaceAll("\0", "").replace(/\p{Surrogate}/gu, "\uFFFD"));

const capturedErrorSchema = z.object({
  type: z.enum(["error", "unhandledrejection", "console.error"]),
  message: text().max(MAX_ERROR_MESSAGE_LENGTH),
  stack: text().max(MAX_ERROR_STACK_LENGTH).optional(),
  time: z.iso.datetime(),
});

const reportContextSchema = z.object({
  /** Page address without its query string or fragment. */
  url: text().max(MAX_URL_LENGTH),
  userAgent: text().max(MAX_USER_AGENT_LENGTH),
  viewport: z.object({
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
  }),
  /** Oldest first. */
  errors: z.array(capturedErrorSchema).max(MAX_ERRORS),
});

/** Body of `POST /v1/reports`. */
export const createReportSchema = z.object({
  message: text({ error: "message must be a string" })
    .trim()
    .min(1, "message must not be empty")
    .max(MAX_MESSAGE_LENGTH, `message must be at most ${MAX_MESSAGE_LENGTH} characters`),
  context: reportContextSchema.optional(),
  /** True if an image will follow. The response then says where to upload it. */
  screenshot: z.boolean().optional(),
});

export type CapturedError = z.infer<typeof capturedErrorSchema>;
export type ReportContext = z.infer<typeof reportContextSchema>;
export type CreateReportRequest = z.infer<typeof createReportSchema>;

/** Body of the `GET /v1/config` response. */
export interface ConfigResponse {
  /** False hides the widget: the remote off switch. */
  enabled: boolean;
}

/** A signed form upload: send the fields, then the image as `file`. */
export interface ScreenshotUpload {
  url: string;
  fields: Record<string, string>;
}

export interface CreateReportResponse {
  /** Report ID, also written in the body of the GitHub issue. */
  id: string;
  /** Only if the report is still waiting for its screenshot. */
  upload?: ScreenshotUpload;
}
