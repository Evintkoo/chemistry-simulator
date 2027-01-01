// Runs and page steps shared by the trajectory, results, compare, replay, parity and accessibility specs.
// The E2 starter values are written out, so that a changed template cannot pass unnoticed.
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import type { RecipeInput } from "@bstudio/contracts";
import { newProject, settle, submit } from "../../integration/helpers/api.ts";
import { openRun, openView as openAnalysis } from "../../integration/helpers/page.ts";
import { raw, seedStructure } from "./world.ts";

export const RUN_MS = 600_000;

export const MODEL = { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" };
const SHARED = {
  model: MODEL, initial_temperature: 1.2,
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
};
export const NVE = {
  ...SHARED, neighbors: { kind: "verlet", skin: 0.3 }, remove_com: true,
  sampler: { kind: "nve", dt: 0.002, steps: 10000 }, sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 50 },
};
export const MC = {
  ...SHARED, neighbors: { kind: "direct" }, remove_com: false,
  sampler: { kind: "mc_nvt", temperature: 1.2, moves: 200000, initial_step: 0.1, tune_moves: true },
  sampling: { warmup_steps: 50000, thermo_stride: 256, trajectory_stride: 2560 },
};

export type Seeded = { pid: string; structureId: string };

/** A new project with the FCC 4x4x4 lattice of the starter. */
export async function seed(): Promise<Seeded> {
  const project = await newProject("materials");
  return { pid: project.id, structureId: await seedStructure(project.id) };
}

/** Submits through the API and waits for the stated end state. */
export async function apiRun(s: Seeded, action: RecipeInput["action"], parameters: Record<string, unknown>,
  inputs: RecipeInput["inputs"] = [], state = "succeeded"): Promise<string> {
  const { attempt } = await submit(s.pid, { structureId: s.structureId, action, seed: 1, parameters, inputs });
  const last = await settle(attempt.id, RUN_MS);
  if (last.state !== state) throw new Error(`${action} ended ${last.state} (${last.errorCode}), wanted ${state}`);
  return attempt.id;
}

export async function openView(page: Page, attemptId: string, tab: string): Promise<void> {
  await openRun(page, "materials", attemptId);
  await openAnalysis(page, tab);
}

/** The bytes and suggested name of the file a click downloads. */
export async function downloaded(page: Page, control: Locator): Promise<{ name: string; bytes: Buffer; path: string }> {
  const [download] = await Promise.all([page.waitForEvent("download"), control.click()]);
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: readFileSync(path), path };
}

/** The numeric rows of a CSV file, without its header line. */
export function csvRows(text: string): number[][] {
  return text.trimEnd().split(/\r?\n/).slice(1).map((line) => line.split(",").map(Number));
}

export const chunks = (values: number[], width: number): number[][] =>
  Array.from({ length: values.length / width }, (_, i) => values.slice(width * i, width * (i + 1)));

export type Summary = Record<string, { value: number; units: string }>;
export const summaryOf = async (attemptId: string): Promise<Summary> => (await raw.summary(attemptId)) as unknown as Summary;

/** The cells of the row whose first cell holds `id`, as numbers; the table is virtualized, so it is scrolled first. */
export async function tableRow(group: Locator, id: number): Promise<number[]> {
  const row = group.locator(`tbody tr:has(td:first-child[title="${id}"])`);
  for (let step = 0; step < 200 && (await row.count()) === 0; step++) {
    // The rows are drawn a frame after the scroll (WebKit shows it): looking at once reads the old ones and scrolls on,
    // past the row asked for.
    await group.evaluate((element, reset) => new Promise<void>((drawn) => {
      element.scrollTop = reset ? 0 : element.scrollTop + 200;
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(drawn, 0)));
    }), step === 0);
  }
  await expect(row).toHaveCount(1);
  return row.locator("td").evaluateAll((cells) => cells.map((c) => Number(c.getAttribute("title"))));
}
