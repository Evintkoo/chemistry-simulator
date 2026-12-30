// The one Playwright configuration of every suite that needs the running stack. It is also the
// global setup it names. stack.ts is imported late: its address depends on the plan set here.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FullConfig, PlaywrightTestConfig } from "@playwright/test";

const DEVICES = { chromium: "chromium", firefox: "firefox", webkit: "webkit" } as const;
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

export function stackConfig(o: {
  plan: number;
  testDir: string;
  browsers?: ("chromium" | "firefox" | "webkit")[];
}): PlaywrightTestConfig {
  const plan = String(o.plan).padStart(2, "0");
  process.env.BSTUDIO_PLAN = plan;
  const shipped = process.env.BSTUDIO_BASE_URL !== undefined;
  const baseURL = process.env.BSTUDIO_BASE_URL ?? `http://localhost:${8080 + o.plan}`;
  return {
    testDir: o.testDir,
    testMatch: "**/*.spec.ts",
    outputDir: join(ROOT, ".dev", `results-${plan}`),
    workers: 1,
    fullyParallel: false,
    forbidOnly: true,
    retries: 0,
    timeout: 600_000,
    expect: { timeout: 30_000 },
    reporter: [["list"]],
    globalSetup: fileURLToPath(import.meta.url),
    grepInvert: shipped ? /@dev-stack/ : /@shipped/,
    use: { baseURL, trace: "retain-on-failure" },
    projects: (o.browsers ?? ["chromium"]).map((name) => ({ name, use: { browserName: DEVICES[name] } })),
  };
}

/** Keeps the service logs of a suite, also of a failed one. */
async function saveLogs(config: FullConfig): Promise<void> {
  const { stack, planNumber } = await import("./stack.ts");
  const dir = join(ROOT, "release", "evidence", planNumber(), "logs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${basename(dirname(config.configFile ?? "suite/config"))}.ndjson`), await stack("logs"));
}

/** Starts the stack and returns its teardown. With BSTUDIO_BASE_URL set somebody else owns the stack. */
export default async function globalSetup(config: FullConfig): Promise<(() => Promise<void>) | undefined> {
  if (process.env.BSTUDIO_BASE_URL !== undefined) return undefined;
  const { stack } = await import("./stack.ts");
  try {
    await stack("up");
  } catch (error) {
    await saveLogs(config).catch((e: Error) => console.error(`logs not saved: ${e.message}`));
    throw error;
  }
  return async () => {
    await saveLogs(config);
    if (process.env.BSTUDIO_KEEP !== "1") await stack("down", "--reset");
  };
}
