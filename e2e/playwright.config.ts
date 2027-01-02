import { defineConfig, devices } from "@playwright/test";

// Not the port `pnpm dev` uses, so both can run at once.
const DEMO_PORT = "5199";

export default defineConfig({
  testMatch: "*.spec.ts",
  fullyParallel: true,
  timeout: 15_000,
  use: { baseURL: `http://localhost:${DEMO_PORT}` },
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] }, // Safari's engine
  ],
  webServer: {
    command: "node ../apps/demo-site/serve.mjs",
    url: `http://localhost:${DEMO_PORT}`,
    env: { DEMO_PORT },
  },
});
