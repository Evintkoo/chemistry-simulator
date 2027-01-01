import { describe, expect, it } from "vitest";
import { buildLattice } from "@bstudio/domain-core/structure";
import {
  ATOM_COUNTS, changesOf, setupFromConfig, structureFor, withLength, withMethod, previewSeconds, previewWords,
} from "./setup.ts";

const lattice = (cells: number, density: number) => {
  const built = buildLattice({ kind: "fcc", cells: [cells, cells, cells], density });
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
};
const md = (structure = lattice(4, 0.8)) => ({
  schema_version: "1.0", edition: "materials", action: "md", seed: 7, structure,
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.4 }, initial_temperature: 1.4, remove_com: true,
  sampler: { kind: "nve", dt: 0.002, steps: 20000 },
  sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
});

describe("setupFromConfig", () => {
  it("fills every setting from the run's own config", () => {
    const got = setupFromConfig(md());
    expect(got).toMatchObject({ atoms: 256, density: "0.8", hand: false });
    expect(got.raw).toMatchObject({
      ensemble: "nve", temperature: "1.4", steps: "20000", seed: "7", skin: "0.4", warmup: "2000", memoryMib: "1024", removeCom: true,
    });
  });

  it("reads a Monte Carlo and a relaxation config", () => {
    const mc = setupFromConfig({ ...md(), action: "mc", neighbors: { kind: "direct" }, remove_com: false,
      sampler: { kind: "mc_nvt", temperature: 1.2, moves: 204800, initial_step: 0.2, tune_moves: false } });
    expect(mc.raw).toMatchObject({ ensemble: "mc", moves: "204800", initialStep: "0.2", tuneMoves: false });
    const relax = setupFromConfig({ ...md(), action: "relax", sampler: { kind: "relax", force_tol: 1e-6, energy_tol: 1e-10, max_steps: 500 } });
    expect(relax.raw).toMatchObject({ ensemble: "relax", maxSteps: "500", forceTol: "0.000001" });
  });

  it("says atoms were edited by hand when they are no face-centred cubic lattice", () => {
    const moved = lattice(4, 0.8);
    moved.atoms.positions[3] = [0.1, 0.2, 0.3];
    expect(setupFromConfig(md(moved))).toMatchObject({ atoms: 256, hand: true });
    const fewer = lattice(4, 0.8);
    fewer.atoms.ids.pop();
    fewer.atoms.positions.pop();
    expect(setupFromConfig(md(fewer))).toMatchObject({ atoms: 255, hand: true });
  });
});

describe("changesOf", () => {
  const base = setupFromConfig(md());

  it("is empty for an untouched setup, however a number is typed", () => {
    expect(changesOf(base, base)).toEqual({});
    expect(changesOf(base, { ...base, raw: { ...base.raw, temperature: "1.40" } })).toEqual({});
  });

  it("gives the old value of each changed setting", () => {
    const now = { ...base, atoms: 500, density: "0.5", raw: { ...base.raw, temperature: "2", steps: "100000", cutoff: "3" } };
    expect(changesOf(base, now)).toEqual({ atoms: "256", density: "0.8", temperature: "1.4", length: "20000", cutoff: "2.5" });
  });

  it("names the method in words", () => {
    expect(changesOf(base, withMethod(base, "mc")).method).toBe("Atoms in motion");
  });
});

it("keeps what both methods share when the method changes", () => {
  const base = setupFromConfig(md());
  expect(withMethod(base, "mc").raw).toMatchObject({ ensemble: "mc", temperature: "1.4", seed: "7", steps: "10000" });
  expect(withMethod(withMethod(base, "mc"), "nve").raw.ensemble).toBe("nve");
});

it("sets the length of whichever method is chosen", () => {
  const base = setupFromConfig(md());
  expect(withLength(base, "100000").raw.steps).toBe("100000");
  expect(withLength(withMethod(base, "mc"), "5").raw.moves).toBe("5");
  expect(withLength(withMethod(base, "relax"), "6").raw.maxSteps).toBe("6");
});

describe("structureFor", () => {
  const config = md();
  const base = setupFromConfig(config);

  it("is null while atoms and density are as they were", () => {
    expect(structureFor(base, { ...base, raw: { ...base.raw, temperature: "2" } })).toBeNull();
  });

  it("builds the lattice asked for", () => {
    const got = structureFor(base, { ...base, atoms: 500 });
    expect(got).toEqual({ ok: true, value: lattice(5, 0.8) });
  });

  it("rebuilds hand-edited atoms that are replaced with a lattice, even at the same count", () => {
    const moved = lattice(4, 0.8);
    moved.atoms.positions[0] = [0.1, 0.1, 0.1];
    const hand = setupFromConfig(md(moved));
    const replaced = { ...hand, hand: false };
    expect(structureFor(hand, replaced)).toMatchObject({ ok: true });
    expect(changesOf(hand, replaced)).toEqual({ atoms: "256, edited by hand" });
  });

  it("refuses a density that is no number", () => {
    expect(structureFor(base, { ...base, density: "" })).toMatchObject({ ok: false });
  });
});

it("offers the face-centred cubic counts", () => {
  expect(ATOM_COUNTS).toEqual([256, 500, 864, 1372, 2048, 4000]);
});

it("estimates the preview time at normal speed", () => {
  expect(previewSeconds(setupFromConfig(md()))).toBe(33);
});

it.each([[33, "33 s"], [89, "89 s"], [90, "2 min"], [1667, "28 min"], [5399, "90 min"], [5400, "2 h"]])("says %s seconds as %s", (seconds, words) => {
  expect(previewWords(seconds)).toBe(words);
});

it("fills what an old config does not say from the starting values, and compares switches as they are", () => {
  const bare = { ...md(), model: undefined, neighbors: undefined, sampling: undefined, execution: undefined };
  const got = setupFromConfig(bare);
  const full = setupFromConfig(md());
  expect([got.raw.cutoffMode, got.raw.neighbors]).toEqual(["force_shift", "verlet"]);
  expect(changesOf({ ...full, raw: { ...full.raw, removeCom: false } }, full)).toHaveProperty("removeCom");
});

it("says that a density so low that the box passes 10,000,000 sigma is refused", () => {
  const base = setupFromConfig(md());
  expect(structureFor(base, { ...base, density: "1e-30" })).toMatchObject({
    ok: false, error: { message: "The box is too large: each edge may be at most 10,000,000 sigma." },
  });
});
