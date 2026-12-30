import { basename } from "node:path";
import type { FullConfig } from "@playwright/test";
import { afterAll, expect, test, vi } from "vitest";
import globalSetup, { stackConfig } from "../helpers/playwright.ts";
import { stack } from "../helpers/stack.ts";

const config = { configFile: "/x/unit/playwright.config.ts" } as FullConfig;

afterAll(async () => {
  vi.unstubAllEnvs();
  await stack("down", "--reset");
});

test("stackConfig", () => {
  const made = stackConfig({ plan: 6, testDir: "." });
  expect(made).toMatchObject({ testDir: ".", workers: 1, use: { baseURL: "http://localhost:8086" }, grepInvert: /@shipped/ });
  expect(made.projects).toEqual([{ name: "chromium", use: { browserName: "chromium" } }]);
  expect(basename(made.globalSetup as string)).toBe("playwright.ts");
  expect(stackConfig({ plan: 7, testDir: ".", browsers: ["firefox", "webkit"] }).projects?.map((p) => p.name))
    .toEqual(["firefox", "webkit"]);
  vi.stubEnv("BSTUDIO_BASE_URL", "http://localhost:9999");
  expect(stackConfig({ plan: 9, testDir: "." })).toMatchObject({ grepInvert: /@dev-stack/, use: { baseURL: "http://localhost:9999" } });
  vi.unstubAllEnvs();
  process.env.BSTUDIO_PLAN = "06";
});

test("with BSTUDIO_BASE_URL nothing is started", async () => {
  vi.stubEnv("BSTUDIO_BASE_URL", "http://localhost:9999");
  await expect(globalSetup(config)).resolves.toBeUndefined();
  vi.unstubAllEnvs();
});

test("setup starts the stack; teardown keeps it with BSTUDIO_KEEP and else removes it", async () => {
  vi.stubEnv("BSTUDIO_KEEP", "1");
  const keep = await globalSetup(config);
  await keep?.();
  await expect(stack("sql", "select 1")).resolves.toBe("1\n");
  vi.stubEnv("BSTUDIO_KEEP", "0");
  const remove = await globalSetup(config);
  await remove?.();
  await expect(stack("sql", "select 1")).rejects.toThrow("exited");
});
