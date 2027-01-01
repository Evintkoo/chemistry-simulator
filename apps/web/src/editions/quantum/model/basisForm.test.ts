import { expect, it } from "vitest";
import type { BasisCatalog, QuantumStructure } from "@bstudio/contracts";
import catalogJson from "@bstudio/domain-core/data/basis-catalog.json" with { type: "json" };
import { frozen } from "../../../app/testModules.ts";
import { aoCount, eriBytes, providerMemory, recipeIssues, toRecipeInput } from "./basisForm.ts";
import { h2Structure, type QcRaw } from "./starter.ts";
import { starterH2 } from "./starter.ts";

const sets = frozen((catalogJson as BasisCatalog).entries);
const shells = (name: string) => sets.find((s) => s.name === name)!.shells;
const raw: QcRaw = frozen({
  basis: "6-31g", energyTol: "1e-9", rmsTol: "2e-7", residualTol: "3e-6", maxIterations: "42", damping: "0.25",
  screening: "1e-11", overlapThreshold: "4e-8", memoryMib: "777", seed: "9", diis: true, provider: "packed",
});

it("counts basis functions", () => {
  expect(aoCount(shells("sto-3g"), [8, 1, 1])).toEqual({ ok: true, value: 7 });
  expect(aoCount(shells("6-31g"), [8, 1, 1])).toEqual({ ok: true, value: 13 });
  expect(aoCount(shells("sto-3g"), [1, 1])).toEqual({ ok: true, value: 2 });
  expect(aoCount(shells("sto-3g"), [11]).ok).toBe(false);
});

it("sizes the integrals per provider", () => {
  expect([eriBytes(13, "dense"), eriBytes(13, "packed"), eriBytes(13, "direct")]).toEqual([228488, 33488, 0]);
});

it("makes the request with the basis by name only", () => {
  expect(toRecipeInput(raw, "s", sets, [1, 1])).toEqual({
    ok: true,
    value: {
      structureId: "s", action: "scf", seed: 9, inputs: [],
      parameters: {
        basis: { name: "6-31g" }, method: "rhf",
        scf: { guess: "core", energy_tol_hartree: 1e-9, density_rms_tol: 2e-7, residual_tol: 3e-6, max_iterations: 42, damping: 0.25, diis: true },
        integrals: { provider: "packed", screening_threshold: 1e-11 },
        algebra: { backend: "pure", overlap_eigenvalue_threshold: 4e-8 },
        execution: { backend: "scalar", threads: 1, memory_budget_mib: 777 },
      },
    },
  });
});

it("reports a number that is not finite at its field", () => {
  const r = toRecipeInput({ ...raw, residualTol: "1e999", seed: "" }, "s", sets, [1, 1]);
  expect(r.ok ? [] : r.error.map((i) => i.path)).toEqual(["/scf/residual_tol", "/seed"]);
});

it("refuses what domain-core refuses", () => {
  const caps = { actions: ["scf", "field"], basisSets: [...sets] };
  const input = toRecipeInput(raw, "s", sets, [1, 1]);
  if (!input.ok) throw new Error("the raw form is valid");
  expect(recipeIssues(h2Structure, input.value, caps)).toEqual([]);
  const charged: QuantumStructure = { ...h2Structure, charge: 1 };
  expect(recipeIssues(charged, input.value, caps).map((i) => i.path)).toEqual(["/structure/charge"]);
});

it("refuses a screening threshold outside 0 to 1e-8", () => {
  const paths = (screening: string) => {
    const r = toRecipeInput({ ...raw, screening }, "s", sets, [1, 1]);
    return r.ok ? [] : r.error.map((i) => i.path);
  };
  for (const value of ["1.01e-8", "1e-6", "-1e-12"]) expect(paths(value)).toEqual(["/integrals/screening_threshold"]);
  for (const value of ["0", "1e-8"]) expect(paths(value)).toEqual([]);
});

it("estimates memory for each provider", () => {
  const caps = { actions: ["scf"], basisSets: [...sets] };
  const input = toRecipeInput(raw, "s", sets, [1, 1]);
  if (!input.ok) throw new Error("the raw form is valid");
  const memory = providerMemory(h2Structure, input.value, caps)!;
  expect(Object.keys(memory)).toEqual(["dense", "packed", "direct"]);
  expect(memory.dense).toBeGreaterThanOrEqual(memory.direct);
  expect(providerMemory({ ...h2Structure, charge: 1 }, input.value, caps)).toBeNull();
});

it("names a basis it does not have and one that lacks an element, and passes on an error without a list", () => {
  const raw = (basis: string): QcRaw => ({ ...starterH2, memoryMib: "512", basis });
  const codes = (r: ReturnType<typeof toRecipeInput>) => (r.ok ? [] : r.error.map((i) => i.path));
  expect(codes(toRecipeInput(raw("nonsense"), "s", sets, [1, 1]))).toEqual(["/basis"]);
  expect(codes(toRecipeInput(raw("sto-3g"), "s", sets, [1, 92]))).toEqual(["/basis"]);
  const input = toRecipeInput(raw("sto-3g"), "s", sets, [1, 1]);
  if (!input.ok) throw new Error("the starting values must be valid");
  const wrongStructure = { ...h2Structure, atoms: [] };
  expect(recipeIssues(wrongStructure, input.value, { actions: ["scf"], basisSets: [...sets] }).length).toBeGreaterThan(0);
});
