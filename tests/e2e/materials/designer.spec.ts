import { expect, test, type Page } from "@playwright/test";
import { api, newProject, unwrap } from "../../integration/helpers/api.ts";
import { baseUrl } from "../../integration/helpers/stack.ts";
import { raw, seedStructure } from "./world.ts";

// The starter values of decision E2, written out so that a changed template cannot pass unnoticed.
const MODEL = { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" };
const EXECUTION = { backend: "scalar", threads: 1, memory_budget_mib: 1024 };
const HEAD = { schema_version: "1.0", edition: "materials", units: "lj_reduced", seed: 1, model: MODEL, execution: EXECUTION };
const NVE = {
  ...HEAD, action: "md", neighbors: { kind: "verlet", skin: 0.3 }, initial_temperature: 1.2, remove_com: true,
  sampler: { kind: "nve", dt: 0.002, steps: 10000 }, sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 50 },
};
const MC = {
  ...HEAD, action: "mc", neighbors: { kind: "direct" }, initial_temperature: 1.2, remove_com: false,
  sampler: { kind: "mc_nvt", temperature: 1.2, moves: 200000, initial_step: 0.1, tune_moves: true },
  sampling: { warmup_steps: 50000, thermo_stride: 256, trajectory_stride: 2560 },
};

const run = (page: Page) => page.getByRole("button", { name: "Run live", exact: true });

async function designer(page: Page) {
  const project = await newProject("materials");
  const structureId = await seedStructure(project.id);
  await page.goto(`${baseUrl}/materials/projects/${project.id}/experiments/new`);
  await expect(run(page)).toBeVisible();
  return { pid: project.id, structureId };
}

async function submitted(page: Page): Promise<string> {
  await run(page).click();
  await page.waitForURL(/\/materials\/runs\//);
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

test("T-M-D02 T-M-S03 the NVE and MC templates submit the stated configs", async ({ page }) => {
  const nve = await designer(page);
  await page.getByLabel("Template").selectOption("nve");
  const config = await raw.config(await submitted(page));
  expect(config).toEqual({ ...NVE, structure: await raw.structure(nve.structureId) });

  await designer(page);
  await page.getByLabel("Template").selectOption("mc");
  await expect(page.getByLabel(/Timestep|\bTime\b/)).toHaveCount(0);
  await expect(page.getByText("Monte Carlo uses direct pairs")).toBeAttached();
  const mc = await raw.config(await submitted(page));
  expect(mc).toMatchObject(MC);
});

test("T-M-D02 the form and the API refuse the same cutoff and potential", async ({ page, request }) => {
  const { pid, structureId } = await designer(page);
  await page.getByText("Advanced", { exact: true }).click();
  await page.getByLabel("Cutoff (σ)").fill("3.3");
  await expect(page.getByLabel("Cutoff (σ)")).toHaveAttribute("aria-invalid", "true");
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");

  const head = ["schema_version", "edition", "action", "units", "seed"];
  const parameters = Object.fromEntries(Object.entries(NVE).filter(([key]) => !head.includes(key)));
  const body = { structureId, action: "md", seed: 1, inputs: [], parameters: { ...parameters, model: { ...MODEL, cutoff: 3.3 } } };
  const headers = { Origin: new URL(baseUrl).origin };
  const refused = await request.post(`${baseUrl}/api/v1/projects/${pid}/recipes`, { data: body, headers });
  expect(refused.status()).toBe(422);
  expect(((await refused.json()) as { issues: { path: string }[] }).issues.map((i) => i.path)).toContain("/model/cutoff");

  // The model sits under Advanced, which the lines above opened.
  await expect(page.getByRole("group", { name: "Method" }).getByRole("radio")).toHaveCount(1);
  const recipes = (await unwrap(api().getProject(pid))).recipes.length;
  const eam = await request.post(`${baseUrl}/api/v1/projects/${pid}/recipes`, {
    data: { ...body, parameters: { ...parameters, model: { ...MODEL, kind: "eam" } } }, headers,
  });
  expect(eam.ok()).toBe(false);
  expect((await unwrap(api().getProject(pid))).recipes).toHaveLength(recipes);
});

test("T-M-D02 a double click submits one job", async ({ page }) => {
  const { pid } = await designer(page);
  const before = (await raw.jobs(pid)).jobs;
  await run(page).dblclick();
  await page.waitForURL(/\/materials\/runs\//);
  expect((await raw.jobs(pid)).jobs).toBe(before + 1);
});

test("T-M-S03 the tutorial creates the 256-atom project and opens the designer", async ({ page }) => {
  // The start page has the gallery; the tutorial project with the E2 settings starts from the reference page.
  await page.goto(`${baseUrl}/materials/reference`);
  await page.getByRole("button", { name: "Start tutorial" }).click();
  await page.waitForURL(/\/materials\/projects\/[^/]+\/experiments\/new/);
  const pid = new URL(page.url()).pathname.split("/")[3]!;
  const project = await unwrap(api().getProject(pid));
  expect(project.structures.map((s) => s.atomCount)).toEqual([256]);
  await expect(page.getByLabel("Template")).toHaveValue("nve");
  for (const [label, value] of [
    ["Cutoff (σ)", "2.5"], ["Starting temperature (ε/kB)", "1.2"], ["Timestep (τ)", "0.002"], ["Steps", "10000"],
    ["Warmup steps", "2000"], ["Thermodynamics stride (steps)", "10"], ["Trajectory stride (steps)", "50"], ["Seed", "1"],
  ] as const) {
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
  }
});
