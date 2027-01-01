import { expect, it } from "vitest";
import { molChanges, molSetupFromConfig, structureChanged } from "./molSetup.ts";
import { moleculeOf } from "./molecules.ts";

const config = {
  action: "scf", seed: 4, structure: moleculeOf("water"), basis: { name: "sto-3g", sha256: "x" }, method: "rhf",
  scf: { guess: "core", energy_tol_hartree: 1e-10, density_rms_tol: 1e-8, residual_tol: 1e-7, max_iterations: 100, damping: 0.2, diis: true },
  integrals: { provider: "packed", screening_threshold: 0 }, algebra: { backend: "pure", overlap_eigenvalue_threshold: 1e-8 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
};

it("fills the setup from the run's own config", () => {
  expect(molSetupFromConfig(config)).toMatchObject({
    structure: config.structure,
    raw: { basis: "sto-3g", seed: "4", residualTol: "1e-7", maxIterations: "100", damping: "0.2", diis: true, provider: "packed", memoryMib: "1024" },
  });
});

it("says what each changed setting was", () => {
  const base = molSetupFromConfig(config);
  expect(molChanges(base, base)).toEqual({});
  const now = { structure: moleculeOf("ammonia"), raw: { ...base.raw, basis: "6-31g", damping: "0.20" } };
  expect(molChanges(base, now)).toEqual({ molecule: "Water", basis: "Quick (STO-3G)" });
  expect(structureChanged(base, now)).toBe(true);
  expect(structureChanged(base, { ...base, raw: now.raw })).toBe(false);
});

it("takes the run's own molecule for unchanged, in whatever order the server stored its fields", () => {
  const stored = { atoms: moleculeOf("water").atoms.map((a) => ({ xyz_bohr: a.xyz_bohr, z: a.z, id: a.id })), multiplicity: 1, charge: 0, schema: "structure.quantum/1" as const };
  const raw = molSetupFromConfig(config).raw;
  expect(structureChanged({ structure: stored, raw }, { structure: moleculeOf("water"), raw })).toBe(false);
});

it("names a basis without words of its own by its stored name", () => {
  const read = molSetupFromConfig(config);
  const base = { ...read, raw: { ...read.raw, basis: "cc-pvdz" } };
  const now = { ...base, raw: { ...base.raw, basis: "sto-3g", damping: "0.5" } };
  expect(molChanges(base, now)).toMatchObject({ basis: "cc-pvdz", damping: base.raw.damping });
});
