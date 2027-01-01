import { describe, expect, it } from "vitest";
import type { ArtifactInfo, ArtifactListResponse } from "@bstudio/contracts";
import { attemptRunning, attemptSucceeded, capabilities, jobResponse, projectDetail, recipeRevision } from "../../../../../../tests/web/fixtures.ts";
import type { Flow, Reply } from "../../../app/flow.ts";
import { frozen } from "../../../app/testModules.ts";
import {
  fieldFigure, fieldFlow, fieldGate, fieldIdOf, fieldPanel, fieldPoll, originFlow, sourceFlow, submitFieldFlow, viewOf,
} from "./fieldPage.ts";
import { atomsOf, meshRequest, sourcePanel, type FieldData } from "./fieldPage.ts";

const run = frozen({ ...attemptSucceeded, edition: "quantum" as const, action: "scf" });
const ok = (value: unknown): Reply => ({ ok: true, value });
const error = { code: "not_found" as const, status: 404, traceId: "t", message: "no", recoverable: false, issues: [] };
const net = { status: "live" as const, lastConfirmedAt: 0 };
const grid = { origin: [-6, -6, -6], axes: [[0.4, 0, 0], [0, 0.4, 0], [0, 0, 0.4]], shape: [2, 2, 2] };

/** Feeds the replies and returns the calls the flow asked for and how it ended. */
function play<T>(flow: Flow<T>, replies: readonly Reply[]) {
  const calls: string[] = [];
  for (let i = 0; ; i += 1) {
    const step = flow(replies.slice(0, i));
    if (!("effect" in step)) return { calls, end: step };
    calls.push(step.effect.call);
    if (i === replies.length) return { calls, end: step };
  }
}

const artifact = (name: string, shape: number[], units: string): ArtifactInfo => ({
  id: name, attemptId: run.id, name, kind: name, sha256: "0".repeat(64), bytes: 8, dtype: "f64", shape, units, validity: "accepted",
});
const list = (artifacts: ArtifactInfo[], summary: Record<string, { value: number; units: string }>, config: object) => ({
  artifacts, config, manifest: { summary, limitations: ["gas phase"] },
}) as unknown as ArtifactListResponse;
const config = {
  quantity: "orbital", orbital_index: 1, grid, method: "rhf", basis: { name: "sto-3g", version: "1" },
  structure: { atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }] },
};

describe("sourceFlow", () => {
  const source = list([artifact("orbital_energies.bsar", [2], "hartree")], { n_occupied: { value: 1, units: "1" } }, config);

  it("reads the orbital energies of the run", () => {
    const { calls, end } = play(sourceFlow(run), [ok(source), ok(Float64Array.from([-0.5, 0.6]))]);
    expect(calls).toEqual(["listArtifacts", "rows"]);
    expect(end).toEqual({ done: {
      nuclei: [[0, 0, 0]],
      orbitals: [{ index: 1, energy: -0.5, occupancy: 2 }, { index: 2, energy: 0.6, occupancy: 0 }],
    } });
  });

  it("asks for nothing on a field run or an unfinished one", () => {
    expect(play(sourceFlow({ ...run, action: "field" }), []).end).toEqual({ done: null });
    expect(play(sourceFlow({ ...run, state: "nonconverged" }), []).end).toEqual({ done: null });
  });

  it("stops at an error", () => {
    expect(play(sourceFlow(run), [{ ok: false, error }])).toEqual({ calls: ["listArtifacts"], end: { error } });
  });
});

describe("fieldFlow", () => {
  const summary = { grid_integral: { value: 2, units: "bohr^3/2" }, min: { value: -1, units: "bohr^-3/2" }, max: { value: 1, units: "bohr^-3/2" } };
  const field = list([artifact("field.bsar", [2, 2, 2], "bohr^-3/2")], summary, config);

  it("reads the attempt, its artifacts and all rows", () => {
    const values = new Float64Array(8);
    const { calls, end } = play(fieldFlow("f"), [ok(run), ok(field), ok(values)]);
    expect(calls).toEqual(["getAttempt", "listArtifacts", "rows"]);
    expect(end).toMatchObject({ done: { data: {
      quantity: "orbital", orbital: 2, units: "bohr^-3/2", integralUnits: "bohr^3/2", integral: 2, min: -1, max: 1, grid, values,
      limitations: ["gas phase"],
    } } });
  });

  it("reads no values while the job runs, and polls until it ends", () => {
    const { calls, end } = play(fieldFlow("f"), [ok(attemptRunning)]);
    expect(calls).toEqual(["getAttempt"]);
    expect(end).toEqual({ done: { attempt: attemptRunning, data: null } });
    expect(fieldPoll({ ok: true, value: { attempt: attemptRunning, data: null } })).toBe(1000);
    expect(fieldPoll({ ok: true, value: { attempt: attemptSucceeded, data: null } })).toBe(false);
    expect(fieldPoll(undefined)).toBe(false);
  });

  it("stops at an error and at a run without a field", () => {
    expect(play(fieldFlow("f"), [{ ok: false, error }]).end).toEqual({ error });
    expect(play(fieldFlow("f"), [ok(run), ok(list([], {}, config))]).end).toMatchObject({ error: { code: "integrity" } });
  });
});

describe("submitFieldFlow", () => {
  const scfConfig = { seed: 1, basis: { name: "sto-3g", shells: [] }, method: "rhf" };
  const project = { ...projectDetail, recipes: [{ ...projectDetail.recipes[0]!, id: run.recipeId, structureId: "structure" }] };
  const options = { quantity: "density" as const, orbital: 1, grid: grid as never };

  it("creates the recipe from the run's config, then the job", () => {
    const flow = submitFieldFlow(run, options, "key");
    const replies = [ok(list([], {}, scfConfig)), ok(project), ok(recipeRevision), ok(jobResponse)];
    const { calls, end } = play(flow, replies);
    expect(calls).toEqual(["listArtifacts", "getProject", "createRecipe", "submitJob"]);
    expect(end).toEqual({ done: jobResponse.attempt.id });
    expect(flow(replies.slice(0, 2))).toMatchObject({ effect: { args: [run.projectId, { structureId: "structure", action: "field" }] } });
    expect(flow(replies.slice(0, 3))).toEqual({ effect: { call: "submitJob", args: [run.projectId, { recipeId: recipeRevision.id }, { idempotencyKey: "key" }] } });
  });

  it("stops at an error", () => {
    expect(play(submitFieldFlow(run, options, "key"), [{ ok: false, error }])).toEqual({ calls: ["listArtifacts"], end: { error } });
  });
});

it("shows the field run itself, or the one in the URL", () => {
  expect(fieldIdOf(run, {})).toBeNull();
  expect(fieldIdOf(run, { field: "f" })).toBe("f");
  expect(fieldIdOf({ ...run, action: "field" }, { field: "f" })).toBe(run.id);
});

it("refuses a field on a run that did not converge", () => {
  expect(fieldGate({ ...run, state: "nonconverged", validity: "partial" }, capabilities, net))
    .toEqual({ enabled: false, reason: "Fields need a converged, accepted SCF run" });
});

it("defaults the view to the middle slice and the isovalue of the quantity", () => {
  expect(viewOf({}, { quantity: "density", grid: grid as never })).toEqual({ iso: 0.02, axis: 2, slice: 0 });
  expect(viewOf({ iso: 0.1, axis: 0, slice: 9 }, { quantity: "orbital", grid: grid as never })).toEqual({ iso: 0.1, axis: 0, slice: 1 });
  expect(viewOf({}, { quantity: "orbital", grid: grid as never }).iso).toBe(0.05);
});

it("has no surface to compute before a field is loaded", () => {
  expect(fieldPanel(null, { state: "loading" }, {})).toEqual({ id: null, field: null, view: null, iso: 0, request: null });
});

it("names a figure after its plane", () => {
  expect(fieldFigure("slice.csv", { iso: 1, axis: 0, slice: 4 })).toEqual({ figure: "slice-x5", ext: "csv" });
  expect(fieldFigure("surface.png", { iso: 1, axis: 0, slice: 4 })).toEqual({ figure: "surface", ext: "png" });
});

it("finds the electronic structure run a field came from: same structure, same basis, newest accepted", () => {
  const recipe = (id: string, action: string, structureId: string) => ({ ...recipeRevision, id, action, structureId });
  const field = { ...run, action: "field", recipeId: "f", createdAt: "2026-05-01T00:00:00Z" };
  const attempt = (id: string, recipeId: string, createdAt: string, validity = "accepted") =>
    ({ ...jobResponse, attempt: { ...run, id, recipeId, createdAt, validity: validity as "accepted" } });
  const project = { ...projectDetail, recipes: [recipe("f", "field", "s"), recipe("q", "scf", "s"), recipe("other", "scf", "t")] };
  const replies = [
    ok(project),
    ok({ items: [attempt("old", "q", "2026-01-01T00:00:00Z"), attempt("elsewhere", "other", "2026-04-01T00:00:00Z")], nextCursor: "n" }),
    ok({ items: [attempt("new", "q", "2026-02-01T00:00:00Z"), attempt("refused", "q", "2026-03-01T00:00:00Z", "invalid")], nextCursor: null }),
    ok({ config: { basis: { name: "6-31g" } } }),
    ok({ config: { basis: { name: "sto-3g" } } }),
  ];
  const got = play(originFlow(field, "sto-3g"), replies);
  expect(got.calls).toEqual(["getProject", "listJobs", "listJobs", "listArtifacts", "listArtifacts"]);
  expect(got.end).toMatchObject({ done: { id: "old" } });
  expect(play(originFlow(field, "cc-pvdz"), replies.slice(0, 5)).end).toEqual({ done: null });
  expect(play(originFlow(run, undefined), []).end).toEqual({ done: run });
  expect(play(originFlow(field, undefined), []).end).toEqual({ done: null });
  expect(play(originFlow(field, "sto-3g"), [{ ok: false, error }]).end).toEqual({ error });
});

it("draws a nucleus it has no element for, and asks for the surface of a loaded field", () => {
  expect(atomsOf([{ id: 1, z: 92, xyz_bohr: [0, 0, 0] }])[0]).toMatchObject({ species: "92" });
  const data = { quantity: "orbital", values: new Float64Array(8), grid } as unknown as FieldData;
  expect(meshRequest(data, 0.1).kind).toBe("signed");
  expect(meshRequest({ ...data, quantity: "density" }, 0.1).kind).toBe("isosurface");
  const ready = { state: "ready" as const, value: { attempt: run, data } };
  expect(fieldPanel("f", ready, {}).request?.kind).toBe("signed");
  expect(fieldPanel("f", ready, { iso: 0.3 }).iso).toBe(0.3);
});

it("offers the form only to a finished, accepted SCF run, and says why not", () => {
  const actions = { busy: false, error: null, onReload() {}, onSubmit() {} };
  const panel = (r: typeof run, source: Parameters<typeof sourcePanel>[1], caps = capabilities as never) =>
    sourcePanel(r, source, caps, net, {}, actions);
  const loading = { state: "loading" as const };
  expect(panel({ ...run, action: "field" }, loading)).toEqual({ error: null, form: null, blocked: null });
  expect(panel({ ...run, state: "failed" as const }, loading).blocked).toBe("Fields need a converged, accepted SCF run");
  expect(panel(run, { state: "error", error }).error).toEqual(error);
  expect(panel(run, loading).form).toBeNull();
  expect(panel(run, { state: "ready", value: null }).form).toBeNull();
  expect(panel(run, { state: "ready", value: { nuclei: [], orbitals: [] } }).form).toMatchObject({ nuclei: [] });
});

it("stops when the recipe of the run is not in its project", () => {
  const options = { quantity: "density" as const, orbital: 1, grid: grid as never };
  const end = submitFieldFlow({ ...run, recipeId: "gone" }, options, "k")([ok({ config: {} }), ok({ ...projectDetail, recipes: [] })]);
  expect("error" in end && end.error.message).toBe("the recipe of this run is not in its project");
});

it("finds no field in a run without a manifest, and says why the form is absent when the server is away", () => {
  const run = { ...attemptSucceeded, edition: "quantum" as const, action: "field" };
  expect(fieldFlow("f")([{ ok: true, value: run }, { ok: true, value: { artifacts: [], manifest: null, config: {} } }]))
    .toMatchObject({ error: { code: "integrity" } });
  const panel = sourcePanel({ ...run, action: "scf", state: "nonconverged" }, { state: "loading" }, capabilities,
    { status: "offline", lastConfirmedAt: null }, {}, { busy: false, error: null, onReload: () => {}, onSubmit: () => {} });
  expect(panel.blocked).toBe("Fields need a converged, accepted SCF run");
});
