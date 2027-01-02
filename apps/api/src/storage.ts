import {
  CreateBucketCommand,
  GetObjectCommand,
  PutBucketCorsCommand,
  PutBucketLifecycleConfigurationCommand,
  PutPublicAccessBlockCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { MAX_SCREENSHOT_BYTES, SCREENSHOT_TYPE, type ScreenshotUpload } from "@bugme/shared";

export interface StorageOptions {
  bucket: string;
  region: string;
  /** For S3-compatible storage. Without it, this is AWS. */
  endpoint?: string | undefined;
  /** Without them, the AWS SDK looks in its usual places, such as AWS_ACCESS_KEY_ID. */
  credentials?: { accessKeyId: string; secretAccessKey: string } | undefined;
  /** The stand-in from docker-compose.yml, which lacks some features of S3. */
  local: boolean;
}

export interface Storage {
  /** Lets the browser upload this report's image, and nothing else, for a few minutes. */
  createUpload(reportId: string): Promise<ScreenshotUpload>;
  /** A link to the image that stops working after a minute. */
  createDownloadUrl(reportId: string): Promise<string>;
}

const UPLOAD_SECONDS = 5 * 60;
const DOWNLOAD_SECONDS = 60;
const KEEP_DAYS = 90;
const FOLDER = "screenshots/";

const objectKey = (reportId: string) => `${FOLDER}${reportId}.jpg`;

/** Both calls only sign, so a slow or failing S3 never delays the API. */
export function createStorage(options: StorageOptions): Storage {
  const client = createClient(options);
  const { bucket: Bucket } = options;
  return {
    async createUpload(reportId) {
      // A signed POST, because a signed PUT cannot limit the size.
      return createPresignedPost(client, {
        Bucket,
        Key: objectKey(reportId),
        Expires: UPLOAD_SECONDS,
        Fields: { "Content-Type": SCREENSHOT_TYPE },
        Conditions: [["content-length-range", 1, MAX_SCREENSHOT_BYTES]],
      });
    },
    createDownloadUrl: (reportId) =>
      getSignedUrl(
        client,
        new GetObjectCommand({ Bucket, Key: objectKey(reportId), ResponseContentType: SCREENSHOT_TYPE }),
        { expiresIn: DOWNLOAD_SECONDS },
      ),
  };
}

/** Creates the bucket if needed and applies our rules, replacing its CORS and lifecycle rules. Safe to run again. */
export async function prepareBucket(options: StorageOptions): Promise<void> {
  const client = createClient(options);
  const { bucket: Bucket, region, local } = options;
  try {
    // AWS rejects us-east-1 here, because it is the default.
    const elsewhere = region === "us-east-1" ? {} : { CreateBucketConfiguration: { LocationConstraint: region } };
    await client.send(new CreateBucketCommand({ Bucket, ...(elsewhere as object) }));
  } catch (error) {
    if (!["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes((error as Error).name)) throw error;
  }
  // Any site may try, but every upload needs a signature from us.
  await client.send(
    new PutBucketCorsCommand({
      Bucket,
      CORSConfiguration: { CORSRules: [{ AllowedOrigins: ["*"], AllowedMethods: ["POST"], AllowedHeaders: ["*"] }] },
    }),
  );
  if (local) return;
  await client.send(
    new PutPublicAccessBlockCommand({
      Bucket,
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    }),
  );
  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: "delete-old-screenshots",
            Status: "Enabled",
            Filter: { Prefix: FOLDER },
            Expiration: { Days: KEEP_DAYS },
          },
        ],
      },
    }),
  );
}

function createClient({ region, endpoint, credentials }: StorageOptions): S3Client {
  return new S3Client({
    region,
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    ...(credentials ? { credentials } : {}),
  });
}
