import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  target: "node22",
  clean: true,
  // That package is not published. Seen as our own source, its types are copied in.
  dts: { compilerOptions: { paths: { "@bugme/shared/*": ["../shared/src/*"] } } },
});
