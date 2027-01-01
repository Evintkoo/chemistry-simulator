import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { buildLattice } from "@bstudio/domain-core/structure";
import {
  artifactListMd, attemptSucceeded, capabilities, jobResponse, projectDetail, projectDraft, recipeRevision, structureRevision,
} from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { useState } from "react";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { problemsOf, RunSetup } from "./RunSetup.tsx";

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

it("puts every problem beside the setting it is about", () => {
  const at = (path: string) => ({ path, code: "invalid_value" as const, message: path });
  expect(problemsOf([at("/model/cutoff")], true)).toEqual({ density: "The box is too small for the cutoff. Add atoms or lower the density." });
  expect(problemsOf([at("/model/cutoff")], false)).toEqual({ cutoff: "/model/cutoff" });
  expect(problemsOf([at("/sampler/steps")], false)).toEqual({ length: "/sampler/steps" });
  expect(problemsOf([at("/sampler/moves"), at("/sampler/max_steps")], false)).toEqual({ length: "/sampler/max_steps" });
  expect(problemsOf([at("/sampler/temperature")], false)).toEqual({ temperature: "/sampler/temperature" });
  expect(problemsOf([at("/structure/atoms")], false)).toEqual({ density: "/structure/atoms" });
  expect(problemsOf([at("/elsewhere")], false)).toEqual({ "": "/elsewhere" });
});

const temperature = () => page.getByRole("textbox", { name: "Starting temperature (ε/kB)" });
const button = (name: string) => page.getByRole("button", { name, exact: true });

/** The panel as the run page keeps it while the run on screen changes under it. */
function Changing({ next, previews }: { readonly next: AttemptSnapshot; readonly previews: unknown[] }) {
  const [shown, setShown] = useState<AttemptSnapshot>(run as AttemptSnapshot);
  return (
    <>
      <button type="button" onClick={() => setShown(next)}>Change</button>
      <RunSetup run={shown} onPreview={(data) => previews.push(data)} onRun={() => {}} />
    </>
  );
}

it("forgets what was typed for one run when another one is shown", async () => {
  const other = { ...run, id: "other", state: "queued" as const } as AttemptSnapshot;
  const previews: unknown[] = [];
  await renderApp(<Changing next={other} previews={previews} />,
    { ...routes, "GET /api/v1/attempts/other/artifacts": [{ status: 200, json: { ...artifactListMd, config } }] });
  await temperature().fill("2");
  await button("More: Atoms").click();
  await button("Show the run").click();
  await expect.poll(() => previews.at(-1)).toBeNull();
  await button("Show the new start").click();
  await expect.poll(() => previews.at(-1)).not.toBeNull();
  await button("Change").click();
  await expect.element(temperature()).toHaveValue("1.4");
  // A queued run: the change updates it, and "Keep" takes the change back.
  await temperature().fill("3");
  await expect.element(button("Update queued run")).toBeVisible();
  await button("Keep").click();
  await expect.element(temperature()).toHaveValue("1.4");
}, 60_000);

it("marks what cannot be run, and undoes it", async () => {
  await renderApp(<RunSetup run={run} onPreview={() => {}} onRun={() => {}} />, routes);
  await expect.element(temperature(), { timeout: 30_000 }).toHaveValue("1.4");
  await temperature().fill("x");
  await expect.element(page.getByText("Fix the setting marked above")).toBeVisible();
  await button("Undo changes").click();
  await page.getByRole("textbox", { name: "Density (atoms per σ³)" }).fill("0");
  await expect.element(button("Stop and run with changes")).toHaveAttribute("aria-disabled", "true");
}, 60_000);

it("runs a finished run again as it was", async () => {
  const went: string[] = [];
  const done = { ...run, state: "succeeded" as const, validity: "accepted" as const };
  const app = await renderApp(<RunSetup run={done} onPreview={() => {}} onRun={(id) => went.push(id)} />, routes);
  await button("Run again").click({ timeout: 30_000 });
  await expect.poll(() => went, { timeout: 20_000 }).toEqual([jobResponse.attempt.id]);
  expect(await sent(app, "POST", `/api/v1/projects/${project}/recipes`)).toHaveLength(0);
}, 60_000);

it("runs nothing while the capabilities are unknown", async () => {
  const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const done = { ...run, state: "succeeded" as const, validity: "accepted" as const };
  await renderApp(<RunSetup run={done} onPreview={() => {}} onRun={() => {}} />,
    { ...routes, "GET /api/v1/capabilities": [{ status: 422, json: problem }] });
  await expect.element(page.getByText("Loading the worker capabilities"), { timeout: 30_000 }).toBeVisible();
}, 60_000);

it("offers the changes that were saved and never run", async () => {
  const draft = { ...projectDraft, recipe: { baseRevisionId: "s", value: { temperature: "2.5" } } };
  await renderApp(<RunSetup run={run} onPreview={() => {}} onRun={() => {}} />,
    { ...routes, [`GET /api/v1/projects/${project}/draft`]: [{ status: 200, json: draft }] });
  await button("Use my unfinished changes").click({ timeout: 30_000 });
  await expect.element(temperature()).toHaveValue("2.5");
}, 60_000);

it("promises no preview time for a Monte Carlo run", async () => {
  const mc = { ...config, action: "mc", neighbors: { kind: "direct" }, sampler: { kind: "mc_nvt", temperature: 1.2, moves: 10000, initial_step: 0.1, tune_moves: true } };
  await renderApp(<RunSetup run={{ ...run, action: "mc" }} onPreview={() => {}} onRun={() => {}} />,
    { ...routes, [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config: mc } }] });
  await page.getByRole("textbox", { name: "Temperature (ε/kB)", exact: true }).fill("2");
  await expect.element(button("Stop and run with changes")).toBeVisible();
  expect(page.getByText("of preview at Normal speed").query()).toBeNull();
});
