// W06-07: the run page shows the stored values and nothing else.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { ResultManifest } from "@bstudio/contracts";
import { api, newProject, settle, stored, submit, unwrap } from "../helpers/api.ts";
import { fcc, materialsParameters, mdParameters } from "../helpers/examples.ts";
import { openRun, openView, waitForState, watchPage } from "../helpers/page.ts";
import { stack } from "../helpers/stack.ts";

async function finished(action: "md" | "relax", parameters: Record<string, unknown>, moved: boolean, state: string) {
  const project = await newProject("materials", `W06-07 ${action}`);
  const structure = fcc(4);
  if (moved) structure.atoms.positions[0][0] += 0.1;
  const made = await unwrap(api().createStructure(project.id, { source: "inline", structure, parentId: null }));
  const job = await submit(project.id, { structureId: made.id, action, seed: 1, parameters, inputs: [] });
  expect((await settle(job.attempt.id, 300_000)).state).toBe(state);
  const dir = mkdtempSync(join(tmpdir(), "bstudio-"));
  const artifacts = await stored(job.attempt.id, dir);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf-8")) as ResultManifest;
  const values = Object.entries(manifest.summary as unknown as Record<string, { value: number; units: string }>)
    .filter(([name]) => !name.endsWith("_columns"));
  return { attemptId: job.attempt.id, artifacts, values };
}

test("W06-07 run page shows only stored values", async ({ page }) => {
  const { attemptId, artifacts, values } = await finished("md", mdParameters(2000), false, "succeeded");
  const watch = watchPage(page);
  await openRun(page, "materials", attemptId);
  await waitForState(page, "succeeded", 30_000);
  expect(values.length).toBeGreaterThan(0);
  await openView(page, "Summary");
  await expect(page.locator(".ui-metric")).toHaveCount(values.length);
  // Labels are the app's wording; the title keeps the exact stored number and unit, so the two lists must be equal.
  const titles = await page.locator(".ui-metric .num").evaluateAll((nodes) => nodes.map((n) => n.getAttribute("title")));
  // The page writes the reduced units as symbols, written out here so the check does not read them from the product.
  const symbols = (units: string) => units.replaceAll("epsilon", "ε").replaceAll("sigma", "σ").replaceAll("tau", "τ").replaceAll("k_B", "kB").replaceAll("^2", "²").replaceAll("^3", "³");
  const expected = values.map(([, { value, units }]) => `${String(value)}${units === "" || units === "1" ? "" : ` ${symbols(units)}`}`);
  expect(titles.sort()).toEqual(expected.sort());
  await openView(page, "Record");
  for (const artifact of artifacts) await expect(page.getByText(artifact.sha256, { exact: true })).toBeVisible();

  await openView(page, "Data");
  const metrics = Number((await stack("sql", `select count(*) from app.events where attempt_id = '${attemptId}' and kind = 'metrics'`)).trim());
  expect(metrics).toBeGreaterThan(0);
  await expect(page.getByRole("group", { name: "Metrics" }).locator("table")).toHaveAttribute("aria-rowcount", String(metrics + 1));
  watch.assertClean();
});

test("W06-07 a relax run of one step is not converged on every value", async ({ page }) => {
  const parameters = {
    ...materialsParameters(),
    sampling: { warmup_steps: 0, thermo_stride: 10, trajectory_stride: 100 },
    sampler: { kind: "relax", force_tol: 1e-4, energy_tol: 1e-8, max_steps: 1 },
  };
  const { attemptId, values } = await finished("relax", parameters, true, "nonconverged");
  await openRun(page, "materials", attemptId);
  expect(values.length).toBeGreaterThan(0);
  await openView(page, "Summary");
  await expect(page.locator(".ui-metric")).toHaveCount(values.length);
  await expect(page.locator(".ui-metric").filter({ hasText: "Not converged" })).toHaveCount(values.length);
});
