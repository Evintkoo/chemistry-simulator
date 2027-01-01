// A finished SCF run with two orbitals, and one field run of it whose values are served by rows.
import { artifactListMd, attemptSucceeded, jobResponse, projectDetail, recipeRevision } from "../../../../../../tests/web/fixtures.ts";
import { rowsRoute } from "../../../app/testdata/app.tsx";
import { h2Structure } from "../model/starter.ts";
import { density, gaussians } from "./field.ts";
import { scfData } from "./scf.ts";

export const run = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" as const };
export const energies = { ...artifactListMd.artifacts[0]!, id: "energies", name: "orbital_energies.bsar", dtype: "f64", shape: [2] };
export const values = { ...artifactListMd.artifacts[0]!, id: "values", name: "field.bsar", dtype: "f64", shape: [729], units: "bohr^-3" };
export const scfList = { ...artifactListMd, artifacts: [energies], manifest: scfData.list.manifest, config: { ...scfData.list.config, seed: 1 } };
const s1 = (value: number, units = "1") => ({ value, units });
export const fieldList = {
  ...artifactListMd, artifacts: [values],
  manifest: { ...artifactListMd.manifest!, summary: { grid_integral: s1(2), min: s1(0), max: s1(0.4) }, limitations: [] },
  config: { structure: h2Structure, basis: { name: "sto-3g", version: "1" }, method: "rhf", quantity: "density", orbital_index: 0, grid: density.grid },
};
export const summary = (({ id, structureId, action, configSha256, createdAt }) => ({ id, structureId, action, configSha256, createdAt }))(recipeRevision);
export const recipe = { ...summary, id: run.recipeId, action: "scf" as const };
export const project = { ...projectDetail, recipes: [recipe] };
export const field = { ...run, id: "field-1", action: "field" as const, recipeId: "field-recipe" };
export const routes = {
  [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: scfList }],
  ...rowsRoute(energies, new Float64Array([-0.58, 0.67])),
  [`GET /api/v1/projects/${run.projectId}`]: [{ status: 200, json: project }],
  [`POST /api/v1/projects/${run.projectId}/recipes`]: [{ status: 201, json: recipeRevision }],
  [`POST /api/v1/projects/${run.projectId}/jobs`]: [{ status: 202, json: { ...jobResponse, attempt: { ...jobResponse.attempt, id: "field-1" } } }],
  "GET /api/v1/attempts/field-1/artifacts": [{ status: 200, json: fieldList }],
  ...rowsRoute(values, gaussians(1)),
};
