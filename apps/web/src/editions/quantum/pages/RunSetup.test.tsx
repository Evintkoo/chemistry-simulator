import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
  artifactListMd, attemptSucceeded, capabilities, jobResponse, projectDetail, recipeRevision, structureRevision,
} from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { moleculeOf } from "../model/molecules.ts";
import { RunSetup } from "./RunSetup.tsx";

afterEach(cleanupApp);

const config = {
  schema_version: "1.0", edition: "quantum", action: "scf", seed: 1, structure: moleculeOf("water"), basis: { name: "sto-3g" }, method: "rhf",
  scf: { guess: "core", energy_tol_hartree: 1e-10, density_rms_tol: 1e-8, residual_tol: 1e-8, max_iterations: 100, damping: 0, diis: false },
  integrals: { provider: "dense", screening_threshold: 0 }, algebra: { backend: "pure", overlap_eigenvalue_threshold: 1e-8 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
};
const run = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" as const, recipeId: recipeRevision.id };
const project = run.projectId;

// The fixture's basis sets hold hydrogen only; the engine's have nitrogen too, so hydrogen's shells stand in for it.
const withNitrogen = {
  ...capabilities,
  editions: capabilities.editions.map((e) => (e.edition !== "quantum" ? e : {
    ...e, basisSets: (e.basisSets ?? []).map((b) => ({ ...b, shells: [...b.shells, ...b.shells.filter((x) => x.z === 1).slice(0, 1).flatMap((x) => [{ ...x, z: 7 }, { ...x, z: 7 }, { ...x, z: 7, l: 1 as const }])] })),
  })),
};

it("picks ammonia and runs it as a new molecule of the same settings", async () => {
  const went: string[] = [];
  const shown: (string | null)[] = [];
  const app = await renderApp(<RunSetup run={run} onPreview={(d) => shown.push(d?.kind ?? null)} onRun={(id) => went.push(id)} />, {
    "GET /api/v1/capabilities": [{ status: 200, json: withNitrogen }],
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config } }],
    [`GET /api/v1/projects/${project}`]: [{ status: 200, json: { ...projectDetail, name: "Water", rowVersion: 1 } }],
    ["GET /api/v1/projects"]: [{ status: 200, json: { items: [], nextCursor: null } }],
    [`PATCH /api/v1/projects/${project}`]: [{ status: 200, json: { ...projectDetail, name: "Ammonia" } }],
    [`POST /api/v1/projects/${project}/structures`]: [{ status: 201, json: structureRevision }],
    [`POST /api/v1/projects/${project}/recipes`]: [{ status: 201, json: recipeRevision }],
    [`POST /api/v1/projects/${project}/jobs`]: [{ status: 202, json: jobResponse }],
  });
  await expect.element(page.getByRole("radio", { name: "Water" })).toBeChecked();
  await page.getByRole("radio", { name: "Ammonia" }).click({ force: true });
  await expect.element(page.getByText("Molecule · was Water")).toBeVisible();
  await expect.poll(() => shown.at(-1)).toBe("molecule");
  await page.getByRole("button", { name: "Run with changes" }).click();
  await expect.poll(() => went, { timeout: 8000 }).toEqual([jobResponse.attempt.id]);
  const posted = (await sent(app, "POST", `/api/v1/projects/${project}/structures`))[0] as unknown as { body: { structure: { atoms: { z: number }[] } } };
  expect(posted.body.structure.atoms.map((a) => a.z)).toEqual([7, 1, 1, 1]);
  const renamed = (await sent(app, "PATCH", `/api/v1/projects/${project}`))[0] as unknown as { body: { name: string } };
  expect(renamed.body.name).toBe("Ammonia");
});
