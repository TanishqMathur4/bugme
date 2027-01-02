// Fails the build if the file that every page loads has grown too big.
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const MAX_KB = 15;

const file = await readFile(new URL("dist/widget.js", import.meta.url));
const size = gzipSync(file).length / 1024;
console.log(`widget.js is ${size.toFixed(1)} KB gzipped (limit ${MAX_KB} KB)`);
if (size > MAX_KB) {
  console.error("Too big. Move code that is not needed at page load into a file that loads later.");
  process.exitCode = 1;
}
