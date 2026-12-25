import { z } from "zod";

export const MAX_MESSAGE_LENGTH = 5000;

/** Body of `POST /v1/reports`. */
export const createReportSchema = z.object({
  message: z
    .string({ error: "message must be a string" })
    .trim()
    .min(1, "message must not be empty")
    .max(MAX_MESSAGE_LENGTH, `message must be at most ${MAX_MESSAGE_LENGTH} characters`),
});

export type CreateReportRequest = z.infer<typeof createReportSchema>;

export interface CreateReportResponse {
  /** Report ID, also written in the body of the GitHub issue. */
  id: string;
}
