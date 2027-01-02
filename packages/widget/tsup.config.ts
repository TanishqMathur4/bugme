import { defineConfig, type Options } from "tsup";

const target = "es2022";

const scriptTag: Options = {
  format: "iife",
  outExtension: () => ({ js: ".js" }),
  target,
  minify: true,
};

export default defineConfig([
  {
    ...scriptTag,
    entry: { widget: "src/script-tag.ts" },
    globalName: "BugMe",
  },
  // Loaded by widget.js from the same folder.
  {
    ...scriptTag,
    entry: { screenshot: "src/screenshot.ts" },
    globalName: "BugMeScreenshot",
    noExternal: ["html2canvas-pro"],
  },
  // For npm. Not minified, because the site's own bundler does that.
  {
    entry: ["src/index.ts"],
    outDir: "dist/npm",
    clean: true, // file names change with their contents, so old ones would be published too
    format: ["esm", "cjs"],
    target,
    dts: true,
    splitting: true, // keeps the screenshot code in a separate file
  },
]);
