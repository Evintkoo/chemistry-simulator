// The form, the API and `bmat validate` refuse the same inputs (H2).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { MaterialsStructure } from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";
import { api, newProject, unwrap } from "../../integration/helpers/api.ts";
import { baseUrl, engineExec } from "../../integration/helpers/stack.ts";
import { MC, MODEL, NVE } from "./runs.ts";

type Parameters = Record<string, unknown>;

function lattice(): MaterialsStructure {
  const built = buildLattice({ kind: "fcc", cells: [4, 4, 4], density: 0.8 });
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}

/** `bmat validate` (or `estimate`, which alone checks the memory budget) on the run config made of these parts; `text` may carry 1e999, which JSON cannot build. */
async function validate(structure: MaterialsStructure, action: "md" | "mc", parameters: Parameters,
  text: (config: string) => string = (c) => c, command: "validate" | "estimate" = "validate"): Promise<string> {
  const file = join(mkdtempSync(join(tmpdir(), "parity-")), "config.json");
  const config = { schema_version: "1.0", edition: "materials", action, units: "lj_reduced", seed: 1, structure, ...parameters };
  writeFileSync(file, text(JSON.stringify(config)));
  return (await engineExec(["bmat", command, "--config", "config.json"], { put: { "config.json": file } })).stdout.trim();
}

async function project(structure: MaterialsStructure): Promise<{ pid: string; structureId: string }> {
  const pid = (await newProject("materials")).id;
  const revision = await unwrap(api().createStructure(pid, { source: "inline", structure, parentId: null }));
  return { pid, structureId: revision.id };
}

async function designer(page: Page, structure = lattice()) {
  const made = await project(structure);
  await page.goto(`${baseUrl}/materials/projects/${made.pid}/experiments/new`);
  await expect(page.getByRole("button", { name: "Run live", exact: true })).toBeVisible();
  await page.getByText("Advanced", { exact: true }).click();
  return made;
}

const run = (page: Page) => page.getByRole("button", { name: "Run live", exact: true });
const problems = (page: Page) => page.getByRole("list", { name: "Problems" });

async function refused(made: { pid: string; structureId: string }, action: "md" | "mc", parameters: Parameters) {
  const reply = await api().createRecipe(made.pid, { structureId: made.structureId, action, seed: 1, parameters, inputs: [] });
  if (reply.ok) throw new Error("the API accepted the input");
  return reply.error;
}

test("parity: the starter is accepted by all three", async ({ page }) => {
  const made = await designer(page);
  await expect(run(page)).not.toHaveAttribute("aria-disabled", "true");
  await unwrap(api().createRecipe(made.pid, { structureId: made.structureId, action: "md", seed: 1, parameters: NVE, inputs: [] }));
  expect(await validate(lattice(), "md", NVE)).toBe("ok");
});

const CASES: { name: string; field: string; value: string; path: string; code: string; parameters: Parameters }[] = [
  { name: "cutoff over half the box", field: "Cutoff (σ)", value: "3.3", path: "/model/cutoff", code: "invalid_cell",
    parameters: { ...NVE, model: { ...MODEL, cutoff: 3.3 } } },
  { name: "dt of 0", field: "Timestep (τ)", value: "0", path: "/sampler/dt", code: "invalid_shape",
    parameters: { ...NVE, sampler: { kind: "nve", dt: 0, steps: 10000 } } },
  { name: "stride of 0", field: "Thermodynamics stride (steps)", value: "0", path: "/sampling/thermo_stride", code: "invalid_shape",
    parameters: { ...NVE, sampling: { ...NVE.sampling, thermo_stride: 0 } } },
  { name: "warmup longer than the run", field: "Warmup steps", value: "20000", path: "/sampling/warmup_steps", code: "invalid_shape",
    parameters: { ...NVE, sampling: { ...NVE.sampling, warmup_steps: 20000 } } },
  { name: "memory budget of 1 MiB", field: "Memory budget (MiB)", value: "1", path: "/execution/memory_budget_mib", code: "budget_exceeded",
    parameters: { ...NVE, execution: { ...NVE.execution, memory_budget_mib: 1 } } },
];

for (const c of CASES) {
  test(`parity: ${c.name}`, async ({ page }) => {
    const made = await designer(page);
    await page.getByLabel(c.field, { exact: true }).fill(c.value);
    await expect(run(page)).toHaveAttribute("aria-disabled", "true");
    const error = await refused(made, "md", c.parameters);
    const issue = error.issues.find((i) => i.path === c.path);
    expect(issue, JSON.stringify(error.issues)).toBeDefined();
    await expect(problems(page)).toContainText(issue!.message);
    const command = c.code === "budget_exceeded" ? "estimate" : "validate";
    expect(await validate(lattice(), "md", c.parameters, undefined, command)).toContain(`"${c.code}"`);
  });
}

test("parity: a non-finite number", async ({ page, request }) => {
  const made = await designer(page);
  await page.getByLabel("Atom width σ", { exact: true }).fill("1e999");
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  await expect(problems(page)).toContainText("/model/sigma is not a finite number");
  const marked = { ...NVE, model: { ...MODEL, sigma: 123456789 } };
  const huge = (text: string) => text.replace("123456789", "1e999");
  const reply = await post(request, made.pid, huge(JSON.stringify({ structureId: made.structureId, action: "md", seed: 1, parameters: marked, inputs: [] })));
  expect(reply.status).toBeGreaterThanOrEqual(400);
  expect(reply.body).toContain("model/sigma");
  expect(await validate(lattice(), "md", marked, huge)).toContain('"non_finite"');
});

async function post(request: APIRequestContext, pid: string, body: string) {
  const reply = await request.post(`${baseUrl}/api/v1/projects/${pid}/recipes`, {
    data: body, headers: { Origin: new URL(baseUrl).origin, "Content-Type": "application/json" },
  });
  return { status: reply.status(), body: await reply.text() };
}

test("parity: MC with a Verlet list (the form has no control for it)", async ({ page }) => {
  const made = await designer(page);
  await page.getByLabel("Template").selectOption("mc");
  await expect(page.getByLabel("Neighbor search")).toHaveCount(0);
  const parameters = { ...MC, neighbors: { kind: "verlet", skin: 0.3 } };
  expect((await refused(made, "mc", parameters)).issues.map((i) => i.path)).toContain("/neighbors/kind");
  expect(await validate(lattice(), "mc", parameters)).toContain('"unsupported_model"');
});

test("parity: two species (the form is the structure import)", async ({ page }) => {
  const two = lattice();
  two.species = ["A", "B"] as unknown as MaterialsStructure["species"];
  two.atoms.species_index[0] = 1;
  const pid = (await newProject("materials")).id;
  await page.goto(`${baseUrl}/materials/projects/${pid}/structure`);
  for (const axis of ["x", "y", "z"]) await page.getByLabel(`Import cell ${axis}`).fill("5");
  await page.locator('input[type="file"]').setInputFiles(new URL("fixtures/two_species.xyz", import.meta.url).pathname);
  await expect(page.getByRole("alert").first()).toContainText(/species/);
  const reply = await api().createStructure(pid, { source: "inline", structure: two, parentId: null });
  expect(reply.ok ? "" : JSON.stringify(reply.error.issues)).toContain("species");
  // One species is a limit of the model, not a malformed file: the engine says so.
  expect(await validate(two, "md", NVE)).toContain('"unsupported_model"');
});

test("parity: a pair at 0.3 sigma", async ({ page }) => {
  const close = lattice();
  close.atoms.positions[1] = [0.3, 0, 0];
  const made = await designer(page, close);
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  const error = await refused(made, "md", NVE);
  const issue = error.issues.find((i) => i.path === "/structure");
  expect(issue, JSON.stringify(error.issues)).toBeDefined();
  await expect(problems(page)).toContainText(issue!.message);
  expect(await validate(close, "md", NVE)).toContain('"overlapping_atoms"');
});
