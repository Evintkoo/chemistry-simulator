import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp } from "../../../app/testdata/app.tsx";
import type { StageParts } from "../../../features/live/ui/RunStage.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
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
