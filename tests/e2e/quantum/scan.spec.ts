// Q-D06: the H2 bond scan, with failed and cancelled points as gaps.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { api, settle, submit } from "../../integration/helpers/api.ts";
import { openRun, openView } from "../../integration/helpers/page.ts";
import { raw, scfParameters, shown, DEFAULT_RAW, example, seedMolecule, submitScf, type QcRaw } from "./support/helpers.ts";
import { pyscfEnergies } from "./support/pyscf.ts";
import { H2, scfRun } from "./support/runs.ts";

const BOHR = 0.529177210903;
// Spike Q1 (ADR 08): with damping 0.7 the most compressed point takes the most iterations, so it is the one a limit stops.
const SCAN: Partial<QcRaw> = { basis: "6-31g", diis: false, damping: "0.7", maxIterations: "100" };
const SLOW = 0.6;
const DISTANCES = [1.5, SLOW, 2.0, 0.74, 0.9];
const SORTED = [...DISTANCES].sort((a, b) => a - b);

// The form with its choice of unit is a measurement of the run. An address with `view=scan` opens the Study sheet.
async function openScan(page: Page, attemptId: string): Promise<void> {
  await openRun(page, "quantum", attemptId);
  await openView(page, "Bond scan");
}

async function startScan(page: Page, attemptId: string): Promise<string> {
  await openScan(page, attemptId);
  await page.getByLabel("Distances", { exact: true }).fill(DISTANCES.join(", "));
  await page.getByRole("button", { name: "Start bond scan" }).click();
  await expect(page).toHaveURL(/\/quantum\/studies\/[0-9a-f-]{36}$/);
  return page.url().split("/").at(-1)!;
}

const points = async (studyId: string) => {
  const reply = await api().getStudy(studyId);
  if (!reply.ok) throw new Error(reply.error.message);
  return [...reply.value.points].sort((a, b) => a.label.distanceBohr! - b.label.distanceBohr!);
};
const settled = async (studyId: string) => {
  for (const p of await points(studyId)) await settle(p.attempt.id, 600_000);
  return points(studyId);
};
const cell = (page: Page, point: number, column: string) =>
  page.locator(`tr[data-point="${point}"] td[data-column="${column}"]`);
/** The table of points is folded under the curve; folded content has no rendered text. */
const openPoints = (page: Page) => page.getByText("All points", { exact: true }).click();
const csvRows = async (page: Page) => {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
  return readFileSync((await file.path())!, "utf8").trimEnd().split("\r\n").slice(1).map((line) => line.split(","));
};

let converged: { iterations: number[]; energies: number[] };

test("T-Q-D06 scan H2 only", async ({ page }) => {
  const water = await seedMolecule(example("water.xyz"), "angstrom");
  const waterRun = await submitScf(water.structureId, water.projectId);
  const heh = await scfRun({ atoms: [{ z: 2, xyz_bohr: [0, 0, 0] }, { z: 1, xyz_bohr: [0, 0, 1.46] }], charge: 1 });
  for (const attemptId of [waterRun, heh.attemptId]) {
    await settle(attemptId, 600_000);
    await openScan(page, attemptId);
    await expect(page.getByRole("button", { name: "Start bond scan" })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Bond scan supports H2 only")).toBeVisible();
  }
});

test("T-Q-D06 T-Q-A20 scan converged", async ({ page }) => {
  const run = await scfRun(H2, SCAN);
  const studyId = await startScan(page, run.attemptId);
  const done = await settled(studyId);
  expect(done.map((p) => p.attempt.state)).toEqual(SORTED.map(() => "succeeded"));
  await page.reload();
  await openPoints(page);

  converged = { iterations: [], energies: [] };
  const hashes = new Set<string>();
  const cases = [];
  for (const [i, p] of done.entries()) {
    const config = await raw.config(p.attempt.id);
    const distance = SORTED[i]! / BOHR;
    expect(config.structure.atoms[1].xyz_bohr[2]).toBe(distance);
    const listed = await api().listArtifacts(p.attempt.id);
    if (!listed.ok) throw new Error(listed.error.message);
    hashes.add(listed.value.manifest!.config_sha256);
    const summary = await raw.summary(p.attempt.id);
    expect(await shown(cell(page, p.index + 1, "energy").locator("[data-value]"))).toBe(summary.e_total.value);
    expect(await shown(cell(page, p.index + 1, "iterations").locator("[data-value]"))).toBe(summary.iterations.value);
    converged.iterations.push(summary.iterations.value);
    converged.energies.push(summary.e_total.value);
    cases.push({ name: `p${i}`, basis: "6-31g", charge: 0, atoms: config.structure.atoms });
  }
  expect(hashes.size).toBe(5);
  const reference = await pyscfEnergies(cases);
  const errors = reference.map((r, i) => Math.abs(r.e_total - converged.energies[i]!));
  expect(reference.every((r) => r.converged)).toBe(true);
  for (const error of errors) expect(error).toBeLessThanOrEqual(1e-7);
  await test.info().attach("observed", { body: JSON.stringify({ scanEnergyErrors: errors, iterations: converged.iterations }) });
});

test("T-Q-A20 scan failed point", async ({ page }) => {
  expect(converged, "the converged scan ran first").toBeTruthy();
  const slow = SORTED.indexOf(SLOW);
  const others = converged.iterations.filter((_, i) => i !== slow);
  const limit = Math.max(...others);
  expect(converged.iterations[slow]!).toBeGreaterThan(limit);

  const run = await scfRun(H2, { ...SCAN, maxIterations: String(limit) }, "succeeded").catch(() =>
    scfRun(H2, { ...SCAN, maxIterations: String(limit) }, "nonconverged"));
  const studyId = await startScan(page, run.attemptId);
  const done = await settled(studyId);
  expect(done.map((p) => p.attempt.state)).toEqual(SORTED.map((d) => (d === SLOW ? "nonconverged" : "succeeded")));
  await page.reload();
  await openPoints(page);

  const failed = done[slow]!;
  await expect(cell(page, failed.index + 1, "energy")).toHaveText("—");
  await expect(page.getByText("1 excluded", { exact: true })).toBeVisible();
  for (const [i, p] of done.entries()) {
    if (i === slow) continue;
    expect(await shown(cell(page, p.index + 1, "energy").locator("[data-value]"))).toBe(converged.energies[i]);
  }
  const rows = await csvRows(page);
  expect(rows.map((r) => (r[1] === "" ? null : Number(r[1])))).toEqual(converged.energies.map((e, i) => (i === slow ? null : e)));

  const before = await raw.jobs(run.projectId);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await points(studyId))[slow]!.attempt.id).not.toBe(failed.attempt.id);
  expect((await settle((await points(studyId))[slow]!.attempt.id, 600_000)).state).toBe("nonconverged");
  const after = await raw.jobs(run.projectId);
  expect(after.count).toBe(before.count);
  expect(after.states.length).toBe(before.states.length + 1);
  await page.reload();
  await openPoints(page);
  await expect(cell(page, failed.index + 1, "energy")).toHaveText("—");
  await expect(page.getByText("1 excluded", { exact: true })).toBeVisible();
});

test("T-Q-D06 scan cancelled point", async ({ page }) => {
  const run = await scfRun(H2);
  const big = await seedMolecule(example("h32_lines_bohr.xyz"), "bohr");
  const blocker = (await submit(big.projectId, {
    structureId: big.structureId, action: "scf", seed: 1, inputs: [],
    parameters: scfParameters({ ...DEFAULT_RAW, basis: "6-31g", provider: "direct" }),
  })).attempt.id;
  await expect.poll(async () => (await api().getAttempt(blocker) as { value: { state: string } }).value.state).toBe("running");

  const studyId = await startScan(page, run.attemptId);
  const queued = await points(studyId);
  expect(queued.map((p) => p.attempt.state)).toEqual(SORTED.map(() => "queued"));
  const target = queued.find((p) => p.index === 2)!;
  await page.goto(`/quantum/runs/${target.attempt.id}`);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(async () => (await api().getAttempt(target.attempt.id) as { value: { state: string } }).value.state).toBe("cancelled");
  expect((await api().getAttempt(blocker) as { value: { state: string } }).value.state).toBe("running");
  await api().cancelAttempt(blocker);
  await settled(studyId);

  await page.goto(`/quantum/studies/${studyId}`);
  await openPoints(page);
  await expect(cell(page, 3, "energy")).toHaveText("—");
  await expect(page.getByText("1 excluded", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("0 excluded", { exact: true })).toBeVisible({ timeout: 600_000 });
  await expect(cell(page, 3, "energy").locator("[data-value]")).toBeVisible();
});
