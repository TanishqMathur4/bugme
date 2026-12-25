import { defineConfig } from "tsup";

// Script-tag build only. The npm builds come with the first release.
export default defineConfig({
  entry: { widget: "src/index.ts" },
  format: "iife",
  globalName: "BugMe",
  outExtension: () => ({ js: ".js" }),
  target: "es2022",
  minify: true,
  noExternal: ["@bugme/shared"],
});
