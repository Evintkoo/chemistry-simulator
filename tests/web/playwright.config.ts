import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  forbidOnly: true,
  use: { baseURL: "http://localhost:8085" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: [
    {
      command: "pnpm --filter web build && pnpm --filter web exec vite preview",
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      url: "http://localhost:8085",
    },
  ],
});
