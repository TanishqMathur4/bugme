import type { ScreenshotUpload } from "@bugme/shared";
import { MAX_SCREENSHOT_BYTES, SCREENSHOT_TYPE } from "@bugme/shared/limits";

const TIMEOUT_MS = 30_000;
const QUALITIES = [0.85, 0.5];

/** Undefined if the image is too large even at low quality. */
export async function toImage(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  for (const quality of QUALITIES) {
    const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, SCREENSHOT_TYPE, quality));
    if (image && image.size <= MAX_SCREENSHOT_BYTES) return image;
  }
  return undefined;
}

/** Sends the image straight to storage. */
export async function uploadImage({ url, fields }: ScreenshotUpload, image: Blob): Promise<void> {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  body.append("file", image); // S3 ignores any field after the file
  const response = await fetch(url, {
    method: "POST",
    body,
    credentials: "omit",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`BugMe: the screenshot upload failed with ${response.status}`);
}
