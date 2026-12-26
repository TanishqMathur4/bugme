import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const issueEventSchema = z.object({
  issue: z.object({ number: z.number().int(), state: z.enum(["open", "closed"]) }),
  repository: z.object({ name: z.string(), owner: z.object({ login: z.string() }) }),
});

/** Checks that GitHub sent exactly this body, using the secret only we and GitHub know. */
export function isValidSignature(secret: string, body: string, signature: string | undefined): boolean {
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const received = Buffer.from(signature ?? "");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
