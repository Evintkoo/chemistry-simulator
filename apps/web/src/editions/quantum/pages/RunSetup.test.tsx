import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  artifactListMd, attemptSucceeded, capabilities, importPreview, jobResponse, projectDetail, projectDraft, recipeRevision, structureRevision,
} from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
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

const files = `GET /api/v1/attempts/${run.id}/artifacts`;
const h2 = { ...config, structure: moleculeOf("h2") };
const routes = (of: object = h2): Routes => ({
  [files]: [{ status: 200, json: { ...artifactListMd, config: of } }],
  [`GET /api/v1/projects/${project}`]: [{ status: 200, json: { ...projectDetail,
    recipes: [{ id: run.recipeId, structureId: projectDetail.structures[0]!.id, action: "scf", configSha256: "0".repeat(64), createdAt: "2026-12-30T10:00:00Z" }] } }],
  [`POST /api/v1/projects/${project}/recipes`]: [{ status: 201, json: recipeRevision }],
  [`POST /api/v1/projects/${project}/jobs`]: [{ status: 202, json: jobResponse }],
});
const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
const nothing = () => {};

it("runs the same setup again, and changed settings of the same molecule as a new recipe", async () => {
  const went: string[] = [];
  const app = await renderApp(<RunSetup run={run} onPreview={nothing} onRun={(id) => went.push(id)} />, routes());
  await press("Run again");
  await expect.poll(() => went).toEqual([jobResponse.attempt.id]);
  expect(await sent(app, "POST", `/api/v1/projects/${project}/recipes`)).toEqual([]);
  await page.getByText("More settings").click();
  await userEvent.fill(page.getByRole("textbox", { name: "Most iterations" }), "50");
  await press("Run with changes");
  await expect.poll(() => went).toHaveLength(2);
  const posted = (await sent(app, "POST", `/api/v1/projects/${project}/recipes`))[0] as unknown as { body: { parameters: { scf: { max_iterations: number } } } };
  expect(posted.body.parameters.scf.max_iterations).toBe(50);
});

it("says what is wrong with a setting, shows either picture and undoes the changes", async () => {
  const shown: (string | null)[] = [];
  await renderApp(<RunSetup run={run} onPreview={(d) => shown.push(d?.kind ?? null)} onRun={nothing} />, routes());
  await page.getByText("More settings").click();
  await userEvent.fill(page.getByRole("textbox", { name: "Most iterations" }), "x");
  await expect.element(page.getByRole("button", { name: "Run with changes" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByRole("alert").first()).toBeVisible();
  await page.getByRole("radio", { name: "Water" }).click({ force: true });
  await expect.poll(() => shown.at(-1)).toBe("molecule");
  await press("Show the run");
  await expect.poll(() => shown.at(-1)).toBeNull();
  await press("Show the new start");
  await expect.poll(() => shown.at(-1)).toBe("molecule");
  await press("Undo changes");
  await expect.element(page.getByRole("button", { name: "Run again" })).toBeVisible();
});

it("offers the changes that were never run, and keeps a queued run as it is when asked", async () => {
  await renderApp(<RunSetup run={{ ...run, state: "queued", validity: null }} onPreview={nothing} onRun={nothing} />, {
    ...routes(),
    [`GET /api/v1/projects/${project}/draft`]: [{ status: 200, json: { ...projectDraft, recipe: { baseRevisionId: null, value: { maxIterations: "7" } } } }],
  });
  await press("Use my unfinished changes");
  await expect.element(page.getByRole("button", { name: "Update queued run" })).toBeVisible();
  await press("Keep");
  await expect.element(page.getByRole("button", { name: "Use my unfinished changes" })).toBeVisible();
  expect(page.getByRole("button", { name: "Keep", exact: true }).query()).toBeNull();
});

it("builds a molecule in the editor, shows it while it is edited, and reads one from a file", async () => {
  const refused = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "Not a molecule.", traceId: "tr", recoverable: false, issues: [] };
  const atoms: number[] = [];
  await renderApp(<RunSetup run={run} onPreview={(d) => atoms.push(d?.kind === "molecule" ? d.atoms.length : 0)} onRun={nothing} />, {
    ...routes(),
    [`POST /api/v1/projects/${project}/imports`]: [
      { status: 422, json: refused },
      { status: 422, json: { ...refused, issues: [{ path: "/file", code: "unreadable", message: "Line 3 is short." }] } },
      { status: 200, json: importPreview },
    ],
  });
  await press("Build or import…");
  await press("Add atom");
  await expect.poll(() => atoms.at(-1)).toBe(3);
  const choose = () => userEvent.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, new File(["x"], "h2.xyz"));
  await choose();
  await expect.element(page.getByText("The file could not be read: Not a molecule.")).toBeVisible();
  await choose();
  await expect.element(page.getByText("The file could not be read: Line 3 is short.")).toBeVisible();
  await choose();
  await expect.poll(() => atoms.at(-1)).toBe(2);
  await press("Close");
  await expect.poll(() => atoms.at(-1)).toBe(0);
  // Closing dropped the edit: it starts from the run's molecule again. Three hydrogens are an odd count, four are not.
  await press("Build or import…");
  await press("Add atom");
  await expect.element(page.getByRole("button", { name: "Use this molecule" })).toHaveAttribute("aria-disabled", "true");
  await press("Add atom");
  await press("Use this molecule");
  await expect.element(page.getByRole("button", { name: "Edit molecule…" })).toBeVisible();
  await expect.element(page.getByText("Molecule · was Hydrogen (H₂)")).toBeVisible();
});

it("starts over for another run in the same panel, and waits for that run's setup", async () => {
  const other = { ...run, id: "0190a000-0000-7000-8000-00000000beef" };
  function Harness() {
    const [shown, setShown] = useState(run);
    return (
      <>
        <button onClick={() => setShown(other)}>Other run</button>
        <RunSetup run={shown} onPreview={nothing} onRun={nothing} />
      </>
    );
  }
  await renderApp(<Harness />, { ...routes(), [`GET /api/v1/attempts/${other.id}/artifacts`]: [{ status: 200, hang: true }] });
  await page.getByRole("radio", { name: "Water" }).click({ force: true });
  await expect.element(page.getByRole("button", { name: "Undo changes" })).toBeVisible();
  await press("Other run");
  await expect.element(page.getByRole("button", { name: "Run again" })).toHaveAttribute("aria-disabled", "true");
  expect(page.getByRole("button", { name: "Undo changes" }).query()).toBeNull();
});

it("takes no run while the server has not said what it can calculate, or has no quantum worker", async () => {
  for (const capabilitiesReply of [
    { status: 200, hang: true as const },
    { status: 200, json: { ...capabilities, editions: capabilities.editions.filter((e) => e.edition !== "quantum") } },
  ]) {
    await renderApp(<RunSetup run={run} onPreview={nothing} onRun={nothing} />, { ...routes(), "GET /api/v1/capabilities": [capabilitiesReply] });
    await page.getByRole("radio", { name: "Water" }).click({ force: true });
    await expect.element(page.getByRole("button", { name: "Run with changes" })).toHaveAttribute("aria-disabled", "true");
    await cleanupApp();
  }
});
