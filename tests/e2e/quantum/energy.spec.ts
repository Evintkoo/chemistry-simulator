import { readFileSync } from "node:fs";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { api, settle, unwrap } from "../../integration/helpers/api.ts";
import { openRun } from "../../integration/helpers/page.ts";
import { DEFAULT_RAW, raw, scfParameters, seedMolecule, shown, submitScf } from "./support/helpers.ts";

const H2_14 = "2\nH2 at 1.4 bohr\nH 0.0 0.0 0.0\nH 0.0 0.0 1.4\n";

async function run(over: Parameters<typeof submitScf>[2] = {}) {
  const seeded = await seedMolecule(H2_14, "bohr");
  const attemptId = await submitScf(seeded.structureId, seeded.projectId, over);
  const attempt = await settle(attemptId, 120_000);
  return { ...seeded, attemptId, attempt };
}

async function view(page: Page, attemptId: string, tab: "SCF" | "Energy"): Promise<void> {
  await openRun(page, "quantum", attemptId);
  await page.getByRole("tab", { name: tab }).click();
}

async function download(page: Page, button: Locator): Promise<{ name: string; data: Buffer }> {
  const waiting = page.waitForEvent("download");
  await button.click();
  const file: Download = await waiting;
  return { name: file.suggestedFilename(), data: readFileSync(await file.path()) };
}

// The buttons of a table sit beside its scroll group, in the same innermost block.
const tableButton = (page: Page, caption: string) =>
  page.locator("div").filter({ has: page.getByRole("group", { name: caption }) }).last().getByRole("button", { name: "Download CSV" });

const csvRows = (data: Buffer) => data.toString("utf8").trimEnd().split("\r\n").slice(1).map((line) => line.split(","));
const PNG = "89504e470d0a1a0a";

test("T-Q-D05 T-Q-S17 T-Q-A19 energy values are the stored ones", async ({ page }) => {
  const { attemptId } = await run();
  const summary = await raw.summary(attemptId);
  await view(page, attemptId, "Energy");
  const e = {
    elec: await shown(page.getByTestId("e_elec")),
    nuclear: await shown(page.getByTestId("e_nuclear")),
    total: await shown(page.getByTestId("e_total")),
  };
  expect(e).toEqual({ elec: summary.e_electronic.value, nuclear: summary.e_nuclear.value, total: summary.e_total.value });
  for (const id of ["e_elec", "e_nuclear", "e_total"]) await expect(page.getByTestId(id)).toHaveAttribute("data-unit", "hartree");
  expect(Math.abs(e.total - (e.elec + e.nuclear))).toBeLessThanOrEqual(1e-10);
  expect(Math.abs(e.nuclear - 1 / 1.4)).toBeLessThanOrEqual(1e-15);
  for (const check of ["trace_error", "idempotency_error", "commutator_residual", "orthogonality_error"]) {
    expect(await shown(page.getByTestId(check))).toBe(summary[check].value);
  }
  const trace = await raw.rows(attemptId, "scf_trace.bsar");
  expect(trace.at(-2)!).toBeLessThan(1e-8);

  const energies = Array.from(await raw.rows(attemptId, "orbital_energies.bsar"));
  const table = page.getByRole("group", { name: "Orbital energies and occupancy" });
  await expect(table.getByRole("columnheader", { name: "energy (hartree)" })).toBeVisible();
  const rows = table.locator("tbody tr:not([aria-hidden])");
  await expect(rows).toHaveCount(energies.length);
  for (let i = 0; i < energies.length; i++) {
    await expect(rows.nth(i).locator("td").nth(0)).toHaveText(String(i + 1));
    await expect(rows.nth(i).locator("td").nth(1)).toHaveAttribute("title", String(energies[i]));
  }

  const orbitalCsv = await download(page, tableButton(page, "Orbital energies and occupancy"));
  expect(orbitalCsv.name).toBe(`${attemptId}-orbitals.csv`);
  expect(csvRows(orbitalCsv.data).map((r) => Number(r[1]))).toEqual(energies);
  const orbitalPng = await download(page, page.getByRole("figure", { name: "Orbital energies" }).getByRole("button", { name: "Download PNG" }));
  expect(orbitalPng.name).toBe(`${attemptId}-orbitals.png`);
  expect(orbitalPng.data.subarray(0, 8).toString("hex")).toBe(PNG);

  await page.getByRole("tab", { name: "SCF" }).click();
  const traceCsv = await download(page, tableButton(page, "SCF trace"));
  expect(traceCsv.name).toBe(`${attemptId}-scf-trace.csv`);
  expect(csvRows(traceCsv.data)).toEqual(Array.from({ length: trace.length / 6 }, (_, i) =>
    Array.from(trace.slice(i * 6, i * 6 + 6), (v) => (Number.isNaN(v) ? "" : String(v)))));
  const tracePng = await download(page, page.getByRole("figure", { name: "log10(residual)" }).getByRole("button", { name: "Download PNG" }));
  expect(tracePng.name).toBe(`${attemptId}-scf-trace.png`);
  expect(tracePng.data.subarray(0, 8).toString("hex")).toBe(PNG);
});

test("T-Q-D05 energy run again repeats the stored recipe", async ({ page }) => {
  const { attemptId } = await run();
  await view(page, attemptId, "Energy");
  await page.getByRole("button", { name: "Run again" }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/quantum/runs/") && !url.pathname.endsWith(attemptId));
  const again = new URL(page.url()).pathname.split("/").at(-1)!;
  expect((await settle(again, 120_000)).state).toBe("succeeded");
  const [first, second] = await Promise.all([attemptId, again].map((id) => unwrap(api().listArtifacts(id))));
  expect(second!.manifest!.config_sha256).toBe(first!.manifest!.config_sha256);
  expect(Math.abs((await raw.summary(again)).e_total.value - (await raw.summary(attemptId)).e_total.value)).toBeLessThanOrEqual(1e-10);
});

test("T-Q-D05 energy of a nonconverged run is never shown or used", async ({ page }) => {
  const { attemptId, attempt, projectId, structureId } = await run({ maxIterations: "1" });
  expect(attempt.state).toBe("nonconverged");
  await view(page, attemptId, "Energy");
  await expect(page.getByText("Not converged").first()).toBeVisible();
  await expect(page.getByTestId("e_total")).toHaveCount(0);
  await expect(page.getByRole("group", { name: /Orbital energies/ })).toHaveCount(0);

  const field = await api().createRecipe(projectId, {
    structureId, action: "field", seed: 1, inputs: [{ name: "scf", attemptId }],
    parameters: {
      ...scfParameters(DEFAULT_RAW), quantity: "density", orbital_index: 0,
      grid: { origin: [-6, -6, -6], axes: [[0.4, 0, 0], [0, 0.4, 0], [0, 0, 0.4]], shape: [31, 31, 34] },
    },
  });
  expect(field.ok ? 201 : field.error.status).toBe(422);
  const good = await submitScf(structureId, projectId);
  await settle(good, 120_000);
  const comparison = await api().createComparison({ attemptIds: [attemptId, good], allowModelDifference: false });
  expect(comparison.ok).toBe(false);
});
