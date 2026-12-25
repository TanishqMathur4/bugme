import { defineConfig } from "@playwright/test";

// Not the port `pnpm dev` uses, so both can run at once.
const DEMO_PORT = "5199";

export default defineConfig({
  testMatch: "*.spec.ts",
  fullyParallel: true,
  timeout: 15_000,
  use: { baseURL: `http://localhost:${DEMO_PORT}`, channel: "chrome" },
  webServer: {
    command: "node ../apps/demo-site/serve.mjs",
    url: `http://localhost:${DEMO_PORT}`,
    env: { DEMO_PORT },
  },
});
