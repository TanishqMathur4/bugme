import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/worker.ts", "src/setup.ts", "src/setup-bucket.ts", "src/create-key.ts"],
  format: "esm",
  target: "node22",
  clean: true,
  noExternal: ["@bugme/shared"], // it exports TypeScript source, so bundle it
});
