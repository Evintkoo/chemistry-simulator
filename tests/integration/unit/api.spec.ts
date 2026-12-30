import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { afterAll, beforeAll, expect, test } from "vitest";
import { api, newProject, read, settle, stored, submit, unwrap } from "../helpers/api.ts";
import { fcc, mdParameters } from "../helpers/examples.ts";
import { openRun, waitForState } from "../helpers/page.ts";
import { stack } from "../helpers/stack.ts";

let browser: Browser;
beforeAll(async () => {
  await stack("up");
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await stack("down", "--reset");
});

test("a project, a job, its stored files and its run page", async () => {
  const project = await newProject("materials", "api spec");
  expect(project.name).toBe("api spec");
  expect((await newProject("quantum")).edition).toBe("quantum");
  const structure = await unwrap(api().createStructure(project.id, { source: "inline", structure: fcc(4), parentId: null }));
  const job = await submit(project.id, { structureId: structure.id, action: "md", seed: 1, parameters: mdParameters(1000), inputs: [] });
  await expect(settle(job.attempt.id, 1)).rejects.toThrow("after 1 ms");
  expect((await settle(job.attempt.id, 120_000)).state).toBe("succeeded");

  const dir = mkdtempSync(join(tmpdir(), "bstudio-"));
  const artifacts = await stored(job.attempt.id, dir);
  expect(artifacts.map((a) => a.name)).toContain("positions.bsar");
  const positions = read(join(dir, "positions.bsar"));
  // 1000/100 - 200/100 frames of 256 atoms.
  expect(positions.header).toMatchObject({ dtype: "f64", shape: [8, 256, 3] });
  expect(positions.payload.byteLength).toBe(8 * 256 * 3 * 8);

  const page = await browser.newPage();
  await openRun(page, "materials", job.attempt.id);
  await waitForState(page, "succeeded", 30_000);
  await expect(waitForState(page, "failed", 1000)).rejects.toThrow("Timeout");
  await page.close();

  const corrupt = readFileSync(join(dir, "positions.bsar"));
  corrupt[0] ^= 1;
  writeFileSync(join(dir, "corrupt.bsar"), corrupt);
  expect(() => read(join(dir, "corrupt.bsar"))).toThrow("bad magic");
});

test("stored of an unknown attempt throws", async () => {
  await expect(stored(randomUUID(), tmpdir())).rejects.toThrow("no stored artifacts");
  await expect(stored("' or 1=1 --", tmpdir())).rejects.toThrow("not an attempt id");
});

test("unwrap names the refusal", async () => {
  await expect(unwrap(api().getProject(randomUUID()))).rejects.toThrow("not_found 404");
});
