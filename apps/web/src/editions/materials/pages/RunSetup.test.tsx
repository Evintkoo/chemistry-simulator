import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { buildLattice } from "@bstudio/domain-core/structure";
import {
  artifactListMd, attemptSucceeded, capabilities, jobResponse, projectDetail, recipeRevision, structureRevision,
} from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { RunSetup } from "./RunSetup.tsx";

afterEach(cleanupApp);

const built = buildLattice({ kind: "fcc", cells: [4, 4, 4], density: 0.8 });
if (!built.ok) throw new Error(built.error.message);
const config = {
  schema_version: "1.0", edition: "materials", action: "md", seed: 1, structure: built.value,
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.3 }, initial_temperature: 1.4, remove_com: true,
  sampler: { kind: "nve", dt: 0.002, steps: 20000 },
  sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
};
const run = { ...attemptSucceeded, action: "md", recipeId: recipeRevision.id, state: "running" as const, validity: null };
const project = run.projectId;
const routes = {
  "GET /api/v1/capabilities": [{ status: 200, json: capabilities }],
  [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config } }],
  [`GET /api/v1/projects/${project}`]: [{ status: 200, json: projectDetail }],
  [`POST /api/v1/projects/${project}/structures`]: [{ status: 201, json: structureRevision }],
  [`POST /api/v1/projects/${project}/recipes`]: [{ status: 201, json: recipeRevision }],
  [`POST /api/v1/attempts/${run.id}/cancel`]: [{ status: 202, json: run }],
  [`POST /api/v1/projects/${project}/jobs`]: [{ status: 202, json: jobResponse }],
};

it("opens More settings and counts what is to fix in it", async () => {
  await renderApp(<RunSetup run={run} onPreview={() => {}} onRun={() => {}} />, routes);
  await page.getByText("More settings").click();
  await page.getByRole("textbox", { name: "Timestep (τ)" }).fill("x");
  await expect.element(page.getByText("More settings (1 to fix)")).toBeVisible();
});

it("fills the setup from the run, marks changes and stops the run for the new one", async () => {
  const went: string[] = [];
  const app = await renderApp(<RunSetup run={run} onPreview={() => {}} onRun={(id) => went.push(id)} />, routes);
  await expect.element(page.getByRole("textbox", { name: "Starting temperature (ε/kB)" })).toHaveValue("1.4");
  expect(page.getByRole("button", { name: /run/i }).query()).toBeNull();

  await page.getByRole("textbox", { name: "Starting temperature (ε/kB)" }).fill("2");
  await page.getByRole("button", { name: "More: Atoms" }).click();
  await expect.element(page.getByText("was 1.4")).toBeVisible();
  await expect.element(page.getByText("was 256")).toBeVisible();
  await page.getByRole("button", { name: "Stop and run with changes" }).click();

  await expect.poll(() => went, { timeout: 8000 }).toEqual([jobResponse.attempt.id]);
  expect(document.activeElement).not.toBe(document.body);
  const posts = (await sent(app, "POST", `/api/v1/projects/${project}/structures`));
  expect(((posts[0] as unknown as { body: unknown }).body as { structure: { atoms: { ids: number[] } } }).structure.atoms.ids).toHaveLength(500);
  const [recipe] = (await sent(app, "POST", `/api/v1/projects/${project}/recipes`)) as unknown as { body: { parameters: { initial_temperature: number } } }[];
  expect(recipe!.body.parameters.initial_temperature).toBe(2);
  // The old run is stopped, and only after the new one was accepted.
  const order = (await app.requests()).filter((r) => r.method === "POST").map((r) => r.path);
  expect(order.indexOf(`/api/v1/attempts/${run.id}/cancel`)).toBeGreaterThan(order.indexOf(`/api/v1/projects/${project}/jobs`));
});
