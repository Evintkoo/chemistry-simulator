import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptRunning, attemptSucceeded, jobResponse, projectDetail, recipeRevision } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, rowsRoute, sent } from "../../../app/testdata/app.tsx";
import type { StageParts } from "../../../features/live/ui/RunStage.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import { h2Structure } from "../model/starter.ts";
import { gaussians, density } from "../testdata/field.ts";
import { scfData } from "../testdata/scf.ts";
import Replay from "./Replay.tsx";

afterEach(cleanupApp);

const run = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" as const };
const list = { ...artifactListMd, artifacts: [], config: { structure: { atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }] } } };
const show = (parts: StageParts) => <><p>{parts.data?.kind ?? parts.empty}</p>{parts.readouts}{parts.transport}</>;

it("puts the molecule on the stage and offers the density and orbitals", async () => {
  await renderPage(<Replay run={run} autoPlay={false} last={null} show={show} />,
    { [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: list }] });
  await expect.element(page.getByText("molecule", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("radio", { name: "Molecule" })).toBeChecked();
  // No orbital table in this run: there is no frontier orbital to ask for.
  await expect.element(page.getByRole("radio", { name: "Lowest empty orbital" })).toBeDisabled();
});

it("says why fields cannot be computed for a run that did not converge", async () => {
  await renderPage(<Replay run={{ ...run, state: "nonconverged", validity: "partial" }} autoPlay={false} last={null} show={show} />,
    { [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: list }] });
  await expect.element(page.getByText("Fields need a converged, accepted SCF run")).toBeVisible();
  await expect.element(page.getByRole("radio", { name: "Electron density" })).toBeDisabled();
});

it("keeps the last density selected at the end of a watched run, until another picture is picked", async () => {
  const last = { header: { kind: "density" }, arrays: {} } as never;
  await renderPage(<Replay run={run} autoPlay={false} last={last} show={show} />,
    { [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: list }] });
  await expect.element(page.getByRole("radio", { name: "Electron density" })).toBeChecked();
  await expect.element(page.getByText("frame", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Molecule" }).click({ force: true });
  await expect.element(page.getByRole("radio", { name: "Molecule" })).toBeChecked();
  await expect.element(page.getByText("molecule", { exact: true })).toBeVisible();
});

// A finished SCF run with two orbitals, and one field run of it whose values are served by rows.
const energies = { ...artifactListMd.artifacts[0]!, id: "energies", name: "orbital_energies.bsar", dtype: "f64", shape: [2] };
const values = { ...artifactListMd.artifacts[0]!, id: "values", name: "field.bsar", dtype: "f64", shape: [729], units: "bohr^-3" };
const scfList = { ...artifactListMd, artifacts: [energies], manifest: scfData.list.manifest, config: { ...scfData.list.config, seed: 1 } };
const s1 = (value: number, units = "1") => ({ value, units });
const fieldList = {
  ...artifactListMd, artifacts: [values],
  manifest: { ...artifactListMd.manifest!, summary: { grid_integral: s1(2), min: s1(0), max: s1(0.4) }, limitations: [] },
  config: { structure: h2Structure, basis: { name: "sto-3g", version: "1" }, method: "rhf", quantity: "density", orbital_index: 0, grid: density.grid },
};
const summary = (({ id, structureId, action, configSha256, createdAt }) => ({ id, structureId, action, configSha256, createdAt }))(recipeRevision);
const recipe = { ...summary, id: run.recipeId, action: "scf" as const };
const project = { ...projectDetail, recipes: [recipe] };
const field = { ...run, id: "field-1", action: "field" as const, recipeId: "field-recipe" };
const routes = {
  [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: scfList }],
  ...rowsRoute(energies, new Float64Array([-0.58, 0.67])),
  [`GET /api/v1/projects/${run.projectId}`]: [{ status: 200, json: project }],
  [`POST /api/v1/projects/${run.projectId}/recipes`]: [{ status: 201, json: recipeRevision }],
  [`POST /api/v1/projects/${run.projectId}/jobs`]: [{ status: 202, json: { ...jobResponse, attempt: { ...jobResponse.attempt, id: "field-1" } } }],
  "GET /api/v1/attempts/field-1/artifacts": [{ status: 200, json: fieldList }],
  ...rowsRoute(values, gaussians(1)),
};
const radio = (name: string) => page.getByRole("radio", { name });

it("computes the density on one click, shows it when the run ends, and asks for it only once", async () => {
  let picture: Blob | null = null;
  const app = await renderPage(<Replay run={run} autoPlay={false} last={null} show={(parts) => {
    parts.captureRef!.current = async () => (picture = new Blob([await (await fetch("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")).arrayBuffer()], { type: "image/png" }));
    return <>{show(parts)}{parts.panel}</>;
  }} />, {
    ...routes,
    "GET /api/v1/attempts/field-1": [{ status: 200, json: { ...attemptRunning, id: "field-1", action: "field" } }, { status: 200, json: field }],
  });
  await expect.element(radio("Electron density"), { timeout: 30_000 }).toBeEnabled();
  await radio("Electron density").click({ force: true });
  await expect.element(page.getByText("Computing…"), { timeout: 20_000 }).toBeVisible();
  await expect.element(page.getByText("density", { exact: true }), { timeout: 30_000 }).toBeVisible();
  await expect.element(page.getByText("Surface at")).toBeVisible();
  await radio("Molecule").click({ force: true });
  await expect.element(page.getByText("molecule", { exact: true })).toBeVisible();
  await radio("Electron density").click({ force: true });
  await expect.element(page.getByText("density", { exact: true }), { timeout: 30_000 }).toBeVisible();
  expect(await sent(app, "POST", `/api/v1/projects/${run.projectId}/jobs`)).toHaveLength(1);
  await page.getByRole("button", { name: "Save picture" }).click();
  await expect.poll(() => picture).not.toBeNull();
}, 120_000);

it("names the energy of a shown orbital and says when the field run failed", async () => {
  const orbital = { ...fieldList, config: { ...fieldList.config, quantity: "orbital", orbital_index: 1 } };
  await renderPage(<Replay run={run} autoPlay={false} last={null} show={show} />, {
    ...routes,
    "GET /api/v1/attempts/field-1": [{ status: 200, json: field }],
    "GET /api/v1/attempts/field-1/artifacts": [{ status: 200, json: orbital }],
  });
  await radio("Lowest empty orbital").click({ force: true, timeout: 30_000 });
  await expect.element(page.getByText("Orbital energy"), { timeout: 30_000 }).toBeVisible();
  cleanupApp();
  await renderPage(<Replay run={run} autoPlay={false} last={null} show={(parts) => <>{show(parts)}{parts.panel}</>} />, {
    ...routes,
    "GET /api/v1/attempts/field-1": [{ status: 200, json: { ...field, state: "failed", validity: null } }],
  });
  await radio("Highest filled orbital").click({ force: true, timeout: 30_000 });
  await expect.element(page.getByText("The field run ended as failed.", { exact: false }), { timeout: 30_000 }).toBeVisible();
}, 120_000);

it("offers a field run the pictures of the SCF run it came from, or says there is none", async () => {
  const other = { ...field, recipeId: "field-recipe" };
  const mine = { ...summary, id: "field-recipe", action: "field" as const };
  const common = {
    "GET /api/v1/attempts/field-1/artifacts": [{ status: 200, json: fieldList }],
    "GET /api/v1/attempts/field-1": [{ status: 200, json: other }],
    ...rowsRoute(values, gaussians(1)),
    ...rowsRoute(energies, new Float64Array([-0.58, 0.67])),
    [`GET /api/v1/projects/${run.projectId}`]: [{ status: 200, json: { ...project, recipes: [recipe, mine] } }],
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: scfList }],
  };
  await renderPage(<Replay run={other} autoPlay={false} last={null} show={show} />,
    { ...common, "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }] });
  await expect.element(page.getByText("No accepted electronic structure run", { exact: false }), { timeout: 30_000 }).toBeVisible();
  await expect.element(radio("Molecule")).toBeDisabled();
  cleanupApp();
  await renderPage(<Replay run={other} autoPlay={false} last={null} show={show} />,
    { ...common, "GET /api/v1/jobs": [{ status: 200, json: { items: [{ ...jobResponse, attempt: run }], nextCursor: null } }] });
  await expect.element(radio("Molecule"), { timeout: 30_000 }).toBeEnabled();
  await radio("Molecule").click({ force: true });
}, 120_000);
