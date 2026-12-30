// Browser proofs of the materials edition on their own stack. Not named playwright.config.ts: ci.py runs each step alone.
import { defineConfig } from "@playwright/test";
import { stackConfig } from "../../integration/helpers/playwright.ts";

const base = stackConfig({ plan: 7, testDir: ".", browsers: ["chromium", "firefox", "webkit"] });

export default defineConfig({
  ...base,
  // Firefox and WebKit run the journey and the viewport only.
  projects: base.projects!.map((p) => (p.name === "chromium" ? p : { ...p, testMatch: /(journey|trajectory)\.spec\.ts$/ })),
});
