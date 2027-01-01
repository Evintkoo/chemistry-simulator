// One input, three doors: the form, the API and the worker CLI must all refuse it, the first two at the same place.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { api, newProject, stored } from "../../integration/helpers/api.ts";
import { baseUrl, engineExec } from "../../integration/helpers/stack.ts";
import { DEFAULT_RAW, example, scfParameters, seedMolecule, type QcRaw, raw } from "./support/helpers.ts";
import { H2, fieldInput, scfRun, type ScfRun } from "./support/runs.ts";

type Config = Record<string, unknown> & { structure: Record<string, unknown>; basis: { name: string } };
const h2Config = () => JSON.parse(example("h2-starter.config.json")) as Config;

/** Exit code and the `code` of the qc.error line of one CLI run. */
async function cli(config: string, scfDir?: string): Promise<{ code: number; error: string | null }> {
  const dir = mkdtempSync(join(tmpdir(), "parity-"));
  try {
    writeFileSync(join(dir, "config.json"), config);
    const verb = scfDir ? "field --scf scf" : "energy";
    const run = await engineExec(["sh", "-c", `/opt/workers/bqchem ${verb} --config config.json --out out 2>&1`], {
      put: { "config.json": join(dir, "config.json"), ...(scfDir ? { scf: scfDir } : {}) },
    });
    const line = run.stdout.split("\n").find((l) => l.includes('"qc.error"'));
    return { code: run.code, error: line ? (JSON.parse(line) as { code: string }).code : null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Opens the folded groups around a field, as pressing their titles does. */
const unfold = (field: Locator) => field.evaluate((element) => {
  for (let d = element.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
});

/** The import panel of the molecule page, up to the refusal. */
async function refusedImport(page: Page, xyz: string, charge: string, multiplicity: string, message: string) {
  const projectId = (await newProject("quantum")).id;
  await page.goto(`/quantum/projects/${projectId}/structure`);
  await page.getByLabel("Units in the file").selectOption("bohr");
  await page.getByLabel("Charge of the file").fill(charge);
  await page.getByLabel("Multiplicity of the file").fill(multiplicity);
  await page.locator('input[type="file"]').setInputFiles({ name: "m.xyz", mimeType: "text/plain", buffer: Buffer.from(xyz) });
  const use = page.getByRole("button", { name: "Use this structure" });
  await expect(use.or(page.getByRole("alert")).first()).toBeVisible();
  if (await use.isVisible()) await use.click();
  // The page may say more than one thing (an empty molecule has its own note); one of them is the API's reason.
  await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
}

/** The API's own answer to an inline structure. */
async function apiStructure(atoms: { z: number; xyz_bohr: number[] }[], charge: number, multiplicity: number) {
  const projectId = (await newProject("quantum")).id;
  const structure = {
    schema: "structure.quantum/1" as const, charge, multiplicity,
    atoms: atoms.map((a, i) => ({ id: i + 1, z: a.z, xyz_bohr: a.xyz_bohr as [number, number, number] })),
  };
  const made = await api().createStructure(projectId, { source: "inline", structure, parentId: null });
  if (!made.ok) return made.error;
  const recipe = await api().createRecipe(projectId,
    { structureId: made.value.id, action: "scf", seed: 1, inputs: [], parameters: scfParameters(DEFAULT_RAW) });
  if (recipe.ok) throw new Error("the API accepted the input");
  return recipe.error;
}

const h = (z: number) => ({ z: 1, xyz_bohr: [0, 0, z] });
const STRUCTURES = [
  { name: "odd electrons", atoms: [h(0), h(1.4)], charge: 1, multiplicity: 1, cli: "invalid_electronic_state" },
  { name: "triplet", atoms: [h(0), h(1.4)], charge: 0, multiplicity: 3, cli: "invalid_electronic_state" },
  { name: "nuclei 0.099 bohr apart", atoms: [h(0), h(0.099)], charge: 0, multiplicity: 1, cli: "overlapping_atoms" },
  { name: "Z 11", atoms: [{ z: 11, xyz_bohr: [0, 0, 0] }, h(3)], charge: 0, multiplicity: 1, cli: "unsupported_model" },
];

for (const row of STRUCTURES) {
  test(`parity: ${row.name}`, async ({ page }) => {
    const error = await apiStructure(row.atoms, row.charge, row.multiplicity);
    const issue = error.issues[0]!;
    const xyz = `${row.atoms.length}\n\n${row.atoms.map((a) => `${a.z === 1 ? "H" : "Na"} ${a.xyz_bohr.join(" ")}`).join("\n")}\n`;
    await refusedImport(page, xyz, String(row.charge), String(row.multiplicity), issue.message);
    const config = h2Config();
    Object.assign(config.structure, {
      charge: row.charge, multiplicity: row.multiplicity, atoms: row.atoms.map((a, i) => ({ id: i + 1, ...a })),
    });
    expect(await cli(JSON.stringify(config))).toEqual({ code: 1, error: row.cli });
  });
}

const DESIGNER = [
  { name: "a non-finite number", label: "energyTol" as const, value: "1e999", path: "/scf/energy_tol_hartree", cli: "non_finite",
    edit: (c: string) => c.replace(/"energy_tol_hartree":[^,}]+/, '"energy_tol_hartree":1e999') },
  { name: "a memory budget of 1 MiB", label: "memoryMib" as const, value: "1", path: "/execution/memory_budget_mib", cli: "budget_exceeded",
    edit: (c: string) => c.replace(/"memory_budget_mib":\d+/, '"memory_budget_mib":1') },
  { name: "1001 iterations", label: "maxIterations" as const, value: "1001", path: "/scf/max_iterations", cli: "invalid_shape",
    edit: (c: string) => c.replace(/"max_iterations":\d+/, '"max_iterations":1001') },
];

/** The API's answer to H2 with one setting changed; the body is sent as text, so that 1e999 survives. */
async function apiRecipe(request: import("@playwright/test").APIRequestContext, path: string, value: string) {
  const made = await seedMolecule(example("h2.xyz"), "angstrom");
  const marker = "\"__value__\"";
  const parameters = scfParameters(DEFAULT_RAW) as Record<string, Record<string, unknown>>;
  const [section, key] = path.slice(1).split("/") as [string, string];
  parameters[section]![key] = "__value__";
  const body = JSON.stringify({ structureId: made.structureId, action: "scf", seed: 1, inputs: [], parameters }).replace(marker, value);
  const reply = await request.post(`/api/v1/projects/${made.projectId}/recipes`, {
    headers: { "Content-Type": "application/json", Origin: baseUrl }, data: Buffer.from(body),
  });
  return { made, status: reply.status(), body: await reply.json() };
}

for (const row of DESIGNER) {
  test(`parity: ${row.name}`, async ({ page, request }) => {
    const { made, status, body } = await apiRecipe(request, row.path, row.value);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(body.issues[0].path).toBe(row.path);
    await page.goto(`/quantum/projects/${made.projectId}/experiments/new`);
    const field = page.locator(`[id="${row.path}"]`);
    await unfold(field);
    await field.fill(row.value);
    await expect(page.locator(`[id="${row.path}-error"]`)).not.toBeEmpty();
    await expect(page.getByRole("button", { name: "Run live" })).toHaveAttribute("aria-disabled", "true");
    expect(await cli(row.edit(example("h2-starter.config.json")))).toEqual({ code: 1, error: row.cli });
  });
}

test("parity: an unknown basis cannot be chosen, and is refused", async ({ page, request }) => {
  const { made, body } = await apiRecipe(request, "/basis/name", '"cc-pvdz"');
  expect(body.code).toBe("unsupported");
  await page.goto(`/quantum/projects/${made.projectId}/experiments/new`);
  await expect(page.locator('[id="/basis"] option')).toHaveText(["Better (6-31G)", "Quick (STO-3G)"]);
  const config = h2Config();
  config.basis.name = "cc-pvdz";
  expect(await cli(JSON.stringify(config))).toEqual({ code: 1, error: "unsupported_model" });
});

const GRID = { origin: [-3, -3, -3], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shape: [7, 7, 7] };
const GRIDS = [
  { name: "a grid axis of 129 points", label: "Points x", value: "129", path: "/grid/shape",
    grid: { ...GRID, shape: [129, 7, 7] } },
  { name: "singular grid axes", label: "Spacing", value: "0", path: "/grid/axes",
    grid: { ...GRID, axes: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] } },
];

let accepted: ScfRun;
for (const row of GRIDS) {
  test(`parity: ${row.name}`, async ({ page }) => {
    accepted ??= await scfRun(H2);
    const refused = await api().createRecipe(accepted.projectId, fieldInput(accepted, { quantity: "density", orbital: 1, grid: row.grid }));
    expect(refused.ok ? null : refused.error.issues[0]!.path).toBe(row.path);
    await page.goto(`/quantum/runs/${accepted.attemptId}?view=fields`);
    await unfold(page.getByLabel(row.label));
    await page.getByLabel(row.label).fill(row.value);
    await page.getByRole("button", { name: "Compute field" }).click();
    await expect(page.locator(`[id="${row.path}-error"]`)).not.toBeEmpty();
    await expect(page).not.toHaveURL(/field=/);

    const dir = mkdtempSync(join(tmpdir(), "scf-"));
    try {
      await stored(accepted.attemptId, dir);
      // A run's config is its stored recipe, not one of its files.
      const config = (await raw.config(accepted.attemptId)) as Config;
      Object.assign(config, { action: "field", quantity: "density", orbital_index: 0, grid: row.grid });
      expect(await cli(JSON.stringify(config), dir)).toEqual({ code: 1, error: "invalid_shape" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("parity: one valid input of each kind is accepted by all three", async ({ page }) => {
  const made = await seedMolecule(example("h2.xyz"), "angstrom");
  await page.goto(`/quantum/projects/${made.projectId}/experiments/new`);
  await page.getByRole("button", { name: "Run live" }).click();
  await expect(page).toHaveURL(/\/quantum\/runs\//);
  const run = await scfRun(H2, {} as Partial<QcRaw>);
  const field = await api().createRecipe(run.projectId, fieldInput(run, { quantity: "density", orbital: 1, grid: GRID }));
  expect(field.ok).toBe(true);
  expect(await cli(example("h2-starter.config.json"))).toEqual({ code: 0, error: null });
});
