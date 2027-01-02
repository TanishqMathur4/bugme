import { defineConfig, type Options } from "tsup";

// Script-tag builds only. The npm builds come with the first release.
const scriptTag: Options = {
  format: "iife",
  outExtension: () => ({ js: ".js" }),
  target: "es2022",
  minify: true,
};

export default defineConfig([
  { ...scriptTag, entry: { widget: "src/index.ts" }, globalName: "BugMe", noExternal: ["@bugme/shared"] },
  // Loaded by widget.js from the same folder.
  {
    ...scriptTag,
    entry: { screenshot: "src/screenshot.ts" },
    globalName: "BugMeScreenshot",
    noExternal: ["html2canvas-pro"],
  },
]);
