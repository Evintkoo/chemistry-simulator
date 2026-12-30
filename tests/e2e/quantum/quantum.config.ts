// Browser proofs of the quantum edition on their own stack. Not named playwright.config.ts: ci.py runs each step alone.
import { defineConfig } from "@playwright/test";
import { stackConfig } from "../../integration/helpers/playwright.ts";

const gates = process.env.QUANTUM_GATES;

export default defineConfig({
  ...stackConfig({ plan: 8, testDir: ".", browsers: ["chromium", "firefox", "webkit"] }),
  ...(gates ? { reporter: [["list"], ["./support/gateReporter.ts"]] } : {}),
});
