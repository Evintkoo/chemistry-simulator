// Inputs shared by the recipe and study tests: program C1's example and an H2 request.
import type { BasisSet, MaterialsStructure, QuantumStructure, RecipeInput } from "@bstudio/contracts";
import { buildLattice } from "../structure/lattice.ts";
import type { EditionCaps } from "./validate.ts";

export function lattice(cells: number, density: number): MaterialsStructure {
  const got = buildLattice({ kind: "fcc", cells: [cells, cells, cells], density });
  if (!got.ok) throw new Error(got.error.message);
  return got.value;
}

/** A box of side 6 with atoms in a row, 2 sigma apart. */
export const box = (atoms = 2): MaterialsStructure => ({
  schema: "structure.materials/1", cell: [6, 6, 6], species: ["A"], mass: 1,
  atoms: {
    ids: Array.from({ length: atoms }, (_, i) => i + 1),
    species_index: Array.from({ length: atoms }, () => 0),
    positions: Array.from({ length: atoms }, (_, i) => [2 * i, 0, 0]),
    images: Array.from({ length: atoms }, () => [0, 0, 0]),
  },
  provenance: { kind: "test", params: {}, parent_sha256: null },
} as MaterialsStructure);

export const h2 = (distance = 1.4): QuantumStructure => ({
  schema: "structure.quantum/1", charge: 0, multiplicity: 1,
  atoms: [{ id: 1, z: 1, xyz_bohr: [0, 0, 0] }, { id: 2, z: 1, xyz_bohr: [0, 0, distance] }],
} as QuantumStructure);

const shell = (z: number, l: 0 | 1) => ({ z, l, exponents: [1], coefficients: [1] });
/** One s function on H, two s and one p shell (5 functions) on O. */
export const BASIS: BasisSet = {
  name: "test", version: "1", source: "test", sha256: "a".repeat(64),
  shells: [shell(1, 0), shell(8, 0), shell(8, 0), shell(8, 1)],
};

export const MATERIALS: EditionCaps = { actions: ["md", "mc", "relax", "analyze"], basisSets: [] };
export const QUANTUM: EditionCaps = { actions: ["scf", "field"], basisSets: [BASIS] };

export const model = { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" };
export const common = {
  model, neighbors: { kind: "verlet", skin: 0.3 }, initial_temperature: 1.2, remove_com: true,
  sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 2048 },
};
export const SAMPLERS = {
  md: { kind: "nve", dt: 0.002, steps: 10000 },
  mc: { kind: "mc_nvt", temperature: 1.2, moves: 10000, initial_step: 0.1, tune_moves: true },
  relax: { kind: "relax", force_tol: 1e-6, energy_tol: 1e-9, max_steps: 500 },
};

export function request(
  action: RecipeInput["action"],
  parameters: Record<string, unknown>,
  inputs: RecipeInput["inputs"] = [],
): RecipeInput {
  return { structureId: "s1", action, seed: 123456, parameters, inputs };
}

export const md = (change: Record<string, unknown> = {}) => request("md", { ...common, sampler: SAMPLERS.md, ...change });
export const mc = (change: Record<string, unknown> = {}) =>
  request("mc", { ...common, neighbors: { kind: "direct" }, sampler: SAMPLERS.mc, ...change });
export const relax = (change: Record<string, unknown> = {}) => request("relax", { ...common, sampler: SAMPLERS.relax, ...change });

export const scfParameters = {
  basis: { name: "test" }, method: "rhf",
  scf: { guess: "core", energy_tol_hartree: 1e-10, density_rms_tol: 1e-8, residual_tol: 1e-7, max_iterations: 100, damping: 0, diis: true },
  integrals: { provider: "packed", screening_threshold: 1e-12 },
  algebra: { backend: "pure", overlap_eigenvalue_threshold: 1e-8 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 2048 },
};
export const scf = (change: Record<string, unknown> = {}) => request("scf", { ...scfParameters, ...change });
export const grid = { origin: [-4, -4, -4], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shape: [8, 8, 8] };
