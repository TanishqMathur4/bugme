import { readOrExit, readStorageOptions } from "./env.js";
import { prepareBucket } from "./storage.js";

// For a real bucket. Run it once, with AWS credentials that may change bucket settings.
const options = readOrExit(readStorageOptions);
await prepareBucket(options);
console.log(`Bucket ready: ${options.bucket}`);
