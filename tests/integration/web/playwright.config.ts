import { stackConfig } from "../helpers/playwright.ts";

const base = stackConfig({ plan: 6, testDir: "." });

// `run`, `a11y` and `reconnect` also run in Firefox and WebKit.
export default {
  ...base,
  projects: [
    { name: "chromium", use: { browserName: "chromium" as const, permissions: ["clipboard-read", "clipboard-write"] } },
    ...(["firefox", "webkit"] as const).map((name) => ({ name, use: { browserName: name }, testMatch: /(run|a11y|reconnect)\.spec\.ts$/ })),
  ],
};
