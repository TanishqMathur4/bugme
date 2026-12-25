import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  target: "node22",
  clean: true,
  noExternal: ["@bugme/shared"], // it exports TypeScript source, so bundle it
});
