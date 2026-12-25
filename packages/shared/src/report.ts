import { z } from "zod";
import {
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_ERROR_STACK_LENGTH,
  MAX_ERRORS,
  MAX_MESSAGE_LENGTH,
  MAX_URL_LENGTH,
  MAX_USER_AGENT_LENGTH,
} from "./limits.js";

const capturedErrorSchema = z.object({
  type: z.enum(["error", "unhandledrejection", "console.error"]),
  message: z.string().max(MAX_ERROR_MESSAGE_LENGTH),
  stack: z.string().max(MAX_ERROR_STACK_LENGTH).optional(),
  time: z.iso.datetime(),
});

const reportContextSchema = z.object({
  /** Page address without its query string or fragment. */
  url: z.string().max(MAX_URL_LENGTH),
  userAgent: z.string().max(MAX_USER_AGENT_LENGTH),
  viewport: z.object({
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
  }),
  /** Oldest first. */
  errors: z.array(capturedErrorSchema).max(MAX_ERRORS),
});

/** Body of `POST /v1/reports`. */
export const createReportSchema = z.object({
  message: z
    .string({ error: "message must be a string" })
    .trim()
    .min(1, "message must not be empty")
    .max(MAX_MESSAGE_LENGTH, `message must be at most ${MAX_MESSAGE_LENGTH} characters`),
  context: reportContextSchema.optional(),
});

export type CapturedError = z.infer<typeof capturedErrorSchema>;
export type ReportContext = z.infer<typeof reportContextSchema>;
export type CreateReportRequest = z.infer<typeof createReportSchema>;

export interface CreateReportResponse {
  /** Report ID, also written in the body of the GitHub issue. */
  id: string;
}
