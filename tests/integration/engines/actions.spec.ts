// E02: every materials action through the API, judged on the stored files.
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { MaterialsStructure, RecipeInput } from "@bstudio/contracts";
import { api, newProject, unwrap } from "../helpers/api.ts";
import { fcc, materialsParameters, mdParameters } from "../helpers/examples.ts";
import { ljSum, msd } from "../helpers/judge.ts";
import { ROOT, stack } from "../helpers/stack.ts";
import { addStructure, expectApiServes, files, run, summaryValue, type Files } from "./support.ts";

const LJ = { sigma: 1, epsilon: 1, cutoff: 2.5, mode: "force_shift" as const };
const T_NVE = 1e-3;
const SEED = 7;
const lattice = fcc(4);
const ATOMS = lattice.atoms.ids.length;

let projectId = "";
let latticeId = "";
let mdRun = "";

test.beforeAll(async () => {
  projectId = (await newProject("materials", "E02")).id;
  latticeId = await addStructure(projectId, lattice);
  mdRun = await run(projectId, { structureId: latticeId, action: "md", seed: SEED, parameters: mdParameters(2000), inputs: [] });
});

async function accepted(attemptId: string, names: string[]): Promise<Files> {
  const attempt = await unwrap(api().getAttempt(attemptId));
  expect([attempt.state, attempt.validity]).toEqual(["succeeded", "accepted"]);
  const stored = await files(attemptId);
  expect(stored.names).toEqual([...names, "manifest.json"].sort());
  await expectApiServes(attemptId, stored);
  return stored;
}

/** The named column of the thermo table, one value per row. */
function thermo(stored: Files): (name: string) => number[] {
  const { shape, values } = stored.array("thermo.bsar");
  const columns = (stored.manifest.summary as unknown as { thermo_columns: string[] }).thermo_columns;
  return (name) => {
    const at = columns.indexOf(name);
    expect(at, name).toBeGreaterThanOrEqual(0);
    return Array.from({ length: shape[0] }, (_, row) => values[row * shape[1] + at]);
  };
}

/** Every frame's potential energy equals the sum computed here from its positions. */
function expectFrameEnergies(stored: Files, frames: number, rowColumn: string): void {
  const positions = stored.array("positions.bsar");
  const steps = stored.array("steps.bsar");
  expect(frames).toBeGreaterThan(0);
  expect(positions.shape).toEqual([frames, ATOMS, 3]);
  expect(steps.shape).toEqual([frames]);
  const column = thermo(stored);
  const rows = column(rowColumn);
  const potential = column("potential");
  let matched = 0;
  for (let f = 0; f < frames; f++) {
    const row = rows.indexOf(steps.values[f]);
    if (row < 0) continue;
    matched += 1;
    const frame = Float64Array.from({ length: ATOMS * 3 }, (_, k) => positions.values[f * ATOMS * 3 + k]);
    const { energy } = ljSum(frame, lattice.cell, LJ);
    expect(Math.abs(energy - potential[row]) / Math.abs(energy)).toBeLessThanOrEqual(1e-10);
  }
  expect(matched).toBe(frames);
  const at = (f: number) => Array.from({ length: ATOMS * 3 }, (_, k) => positions.values[f * ATOMS * 3 + k]);
  expect(at(frames - 1)).not.toEqual(at(0));
}

const RUN_FILES = ["thermo.bsar", "positions.bsar", "images.bsar", "steps.bsar", "checkpoint.bin", "diagnostics.jsonl"];

test("E02 T-M-S01 T-M-S02 T-M-S09 FR-3 md", async () => {
  const stored = await accepted(mdRun, [...RUN_FILES, "velocities_final.bsar"]);
  expectFrameEnergies(stored, 2000 / 100 - 200 / 100, "step");
  const column = thermo(stored);
  const [potential, kinetic, total] = ["potential", "kinetic", "total"].map(column);
  const velocities = stored.array("velocities_final.bsar").values;
  let squares = 0;
  for (let i = 0; i < ATOMS * 3; i++) squares += velocities[i] ** 2;
  expect(Math.abs((0.5 * lattice.mass * squares) / kinetic.at(-1)! - 1)).toBeLessThanOrEqual(1e-10);
  total.forEach((value, row) => expect(Math.abs(value - potential[row] - kinetic[row])).toBeLessThanOrEqual(1e-9 * Math.abs(value)));
  const scale = Math.max(Math.abs(total[0]), kinetic[0]);
  expect(Math.max(...total.map((v) => Math.abs(v - total[0]))) / scale).toBeLessThanOrEqual(T_NVE);
});

test("E02 mc", async () => {
  const attempt = await run(projectId, {
    structureId: latticeId, action: "mc", seed: SEED, inputs: [],
    parameters: { ...materialsParameters(), neighbors: { kind: "direct" }, sampler: { kind: "mc_nvt", temperature: 1.2, moves: 1000, initial_step: 0.1, tune_moves: true } },
  });
  const stored = await accepted(attempt, RUN_FILES);
  expectFrameEnergies(stored, 1000 / 100 - 200 / 100, "move");
  expect((stored.manifest.summary as unknown as { thermo_columns: string[] }).thermo_columns).not.toContain("time");
  const acceptance = summaryValue(stored.manifest, "mc_acceptance");
  expect(acceptance).toBeGreaterThan(0);
  expect(acceptance).toBeLessThan(1);
});

const relaxParameters = {
  ...materialsParameters(),
  sampling: { warmup_steps: 0, thermo_stride: 10, trajectory_stride: 100 },
  sampler: { kind: "relax", force_tol: 1e-4, energy_tol: 1e-8, max_steps: 2000 },
};

function moved(): MaterialsStructure {
  const out = structuredClone(lattice);
  out.atoms.positions[0][0] += 0.1;
  return out;
}

test("E02 relax and vacancy_formation", async () => {
  const start = moved();
  const startId = await addStructure(projectId, start);
  const vacant = structuredClone(start);
  for (const column of [vacant.atoms.ids, vacant.atoms.species_index, vacant.atoms.positions, vacant.atoms.images]) column.pop();
  const vacantId = await addStructure(projectId, vacant);
  const relax = (structureId: string) => run(projectId, { structureId, action: "relax", seed: SEED, parameters: relaxParameters, inputs: [] });
  const relaxFiles = ["relax_trace.bsar", "positions.bsar", "ids.bsar", "diagnostics.jsonl"];

  const pristine = await relax(startId);
  const bulk = await accepted(pristine, relaxFiles);
  const before = ljSum(Float64Array.from(start.atoms.positions.flat()), lattice.cell, LJ);
  const after = ljSum(Float64Array.from(bulk.array("positions.bsar").values), lattice.cell, LJ);
  expect(before.maxForce).toBeGreaterThan(1e-4);
  expect(after.maxForce).toBeLessThanOrEqual(1e-4 * (1 + 1e-9));
  expect(after.energy).toBeLessThan(before.energy);

  const defect = await relax(vacantId);
  const hole = await accepted(defect, relaxFiles);
  const formation = await run(projectId, {
    structureId: startId, action: "analyze", seed: SEED,
    parameters: { ...materialsParameters(), definition: { kind: "vacancy_formation" } },
    inputs: [{ name: "pristine", attemptId: pristine }, { name: "vacancy", attemptId: defect }],
  });
  const stored = await files(formation);
  expect(stored.names.filter((n) => n.endsWith(".bsar"))).toEqual([]);
  const expected = summaryValue(hole.manifest, "energy_potential_final") -
    ((ATOMS - 1) / ATOMS) * summaryValue(bulk.manifest, "energy_potential_final");
  expect(Math.abs(summaryValue(stored.manifest, "vacancy_formation_energy") / expected - 1)).toBeLessThanOrEqual(1e-12);
});

const analyze = (definition: Record<string, unknown>): RecipeInput => ({
  structureId: latticeId, action: "analyze", seed: SEED,
  parameters: { ...materialsParameters(), definition },
  inputs: [{ name: "run", attemptId: mdRun }],
});

test("E02 rdf", async () => {
  const stored = await accepted(await run(projectId, analyze({ kind: "rdf", bins: 100, r_max: 3 })), ["rdf.bsar"]);
  const { shape, values } = stored.array("rdf.bsar");
  expect(shape).toEqual([100, 2]);
  const bins = Array.from({ length: 100 }, (_, i) => ({ r: values[2 * i], g: values[2 * i + 1] }));
  expect(bins.filter((b) => b.r < 0.8).map((b) => b.g)).toEqual(bins.filter((b) => b.r < 0.8).map(() => 0));
  expect(Math.max(...bins.filter((b) => b.r < 1.5).map((b) => b.g))).toBeGreaterThan(1);
});

test("E02 msd", async () => {
  const stored = await accepted(await run(projectId, analyze({ kind: "msd", max_lag_frames: 5 })), ["msd.bsar"]);
  const trajectory = await files(mdRun);
  const positions = trajectory.array("positions.bsar");
  const images = trajectory.array("images.bsar").values;
  const frames = positions.shape[0];
  const unwrapped = Float64Array.from({ length: frames * ATOMS * 3 }, (_, k) => positions.values[k] + images[k] * lattice.cell[k % 3]);
  const expected = msd(unwrapped, frames, ATOMS, 5);
  const { shape, values } = stored.array("msd.bsar");
  expect(shape).toEqual([6, 2]);
  expected.forEach((value, lag) => expect(Math.abs(values[2 * lag + 1] - value)).toBeLessThanOrEqual(1e-10));
  expect(values[1]).toBe(0);
  expect(values[11]).toBeGreaterThan(0);
});

test("E02 an imported and an inline structure have the same canonical bytes", async () => {
  const atoms = lattice.atoms.positions.map((p) => `Ar ${p.join(" ")}`);
  const [a, b, c] = lattice.cell;
  const text = `${ATOMS}\nLattice="${a} 0 0 0 ${b} 0 0 0 ${c}" Properties=species:S:1:pos:R:3\n${atoms.join("\n")}\n`;
  const options = { format: "extxyz" as const, units: "lj_reduced" as const };
  const preview = await unwrap(api().importStructure(projectId, { file: new Blob([text]), options }));
  const imported = await unwrap(api().createStructure(projectId, { source: "import", importId: preview.importId, options, parentId: null }));
  const inline = await unwrap(api().createStructure(projectId, { source: "inline", structure: imported.structure, parentId: null }));
  expect(inline.sha256).toBe(imported.sha256);
  expect(imported.atomCount).toBe(ATOMS);
});

test("F1 a flipped byte of positions.bsar is refused and logged", async () => {
  const attempt = await run(projectId, { structureId: latticeId, action: "md", seed: SEED + 1, parameters: mdParameters(1000), inputs: [] });
  const stored = await files(attempt);
  const positions = stored.artifacts.find((a) => a.name === "positions.bsar")!;
  await stack("corrupt", positions.sha256);
  const reply = await fetch(api().artifactDataUrl(positions.id, 0, positions.shape![0]));
  expect(reply.status).toBe(500);
  expect(((await reply.json()) as { code: string }).code).toBe("integrity");
  expect(await stack("logs")).toContain('"event":"artifact_integrity_failed"');
  // F4: one payload byte changed in a copy, and the manifest check of E02 fails.
  const file = join(stored.dir, "positions.bsar");
  const copy = readFileSync(file);
  copy[copy.length - 1] ^= 1;
  writeFileSync(file, copy);
  expect(() => execFileSync("python3", ["-I", `${ROOT}/tests/integration/py/bsim_read.py`, "manifest", stored.dir], { stdio: "pipe" }))
    .toThrow("sha256 differs");
});
