// A stored md run of three frames of four atoms, and the scripted reads of it.
import { artifactListMd, attemptSucceeded } from "../../../../../../../tests/web/fixtures.ts";
import { rowsRoute } from "../../../../app/testdata/app.tsx";

export const run = { ...attemptSucceeded, action: "md" as const, state: "succeeded" as const, validity: "accepted" as const };
const FRAMES = 3;
const ATOMS = 4;
const named = (name: string) => artifactListMd.artifacts.find((a) => a.name === name)!;
export const files = {
  thermo: { ...named("thermo.bsar"), shape: [3, 5] },
  positions: { ...named("positions.bsar"), shape: [FRAMES, ATOMS, 3] },
  images: { ...named("images.bsar"), shape: [FRAMES, ATOMS, 3] },
  steps: { ...named("steps.bsar"), shape: [FRAMES] },
  speeds: { ...named("steps.bsar"), id: "00000000-0000-4000-8000-0000000000ee", name: "speeds.bsar", kind: "speeds", shape: [FRAMES, ATOMS] },
};
const number = (value: number, units: string) => ({ value, units });
export const list = {
  ...artifactListMd,
  artifacts: Object.values(files),
  manifest: { ...artifactListMd.manifest!, summary: {
    ...artifactListMd.manifest!.summary, cell_x: number(4, "sigma"), cell_y: number(4, "sigma"), cell_z: number(4, "sigma"),
    dt: number(0.002, "tau"), lj_sigma: number(1, "sigma"),
  } },
};
export const artifacts = `GET /api/v1/attempts/${run.id}/artifacts`;

export const STEPS = [0, 100, 200];
export const thermo = rowsRoute(files.thermo, Float64Array.from([0, 1, -2, -1, 1.2, 100, 1.1, -2.1, -1, 1.19, 200, 1.2, -2.2, -1, 1.21]));
export const speeds = rowsRoute(files.speeds, Float64Array.from({ length: FRAMES * ATOMS }, (_, i) => i));

/** Atom `a` of frame `f` sits at (a, f / 10, 0), and never leaves the cell. */
export const frames = {
  ...rowsRoute(files.positions, Float64Array.from({ length: 3 * ATOMS * FRAMES }, (_, i) =>
    (i % 3 === 0 ? Math.floor(i / 3) % ATOMS : i % 3 === 1 ? Math.floor(i / (3 * ATOMS)) / 10 : 0))),
  ...rowsRoute(files.images, new Int32Array(3 * ATOMS * FRAMES)),
  ...rowsRoute(files.steps, Float64Array.from(STEPS)),
};
