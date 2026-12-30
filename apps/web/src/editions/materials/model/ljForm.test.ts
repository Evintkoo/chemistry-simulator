import { describe, expect, it } from "vitest";
import type { Issue } from "@bstudio/contracts";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import { buildLattice } from "@bstudio/domain-core/structure";
import { MATERIALS } from "../../../../../../packages/domain-core/src/recipe/fixtures.ts";
import { jobResponse, recipeRevision } from "../../../../../../tests/web/fixtures.ts";
import mcExample from "../../../../../../examples/materials/starter-mc.json" with { type: "json" };
import nveExample from "../../../../../../examples/materials/starter-nve.json" with { type: "json" };
import type { Reply } from "../../../app/flow.ts";
import { frozen } from "../../../app/testModules.ts";
import { starterMc, starterNve, starterRelax, submitFlow, toRecipeInput, visibleFields, type LjRaw } from "./ljForm.ts";

const input = (raw: LjRaw) => {
  const got = toRecipeInput(frozen({ ...raw }), "s1");
  if (!got.ok) throw new Error(got.error.map((i: Issue) => i.message).join("; "));
  return got.value;
};
const lj = { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" };
const execution = (memory: number) => ({ backend: "scalar", threads: 1, memory_budget_mib: memory });

const NVE = {
  action: "md", seed: 1, inputs: [], parameters: {
    model: lj, neighbors: { kind: "verlet", skin: 0.3 }, initial_temperature: 1.2, remove_com: true,
    sampler: { kind: "nve", dt: 0.002, steps: 10000 },
    sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 50 }, execution: execution(1024),
  },
};
const MC = {
  action: "mc", seed: 1, inputs: [], parameters: {
    model: lj, neighbors: { kind: "direct" }, initial_temperature: 1.2, remove_com: false,
    sampler: { kind: "mc_nvt", temperature: 1.2, moves: 200000, initial_step: 0.1, tune_moves: true },
    sampling: { warmup_steps: 50000, thermo_stride: 256, trajectory_stride: 2560 }, execution: execution(1024),
  },
};
const RELAX = {
  action: "relax", seed: 1, inputs: [], parameters: {
    model: lj, neighbors: { kind: "verlet", skin: 0.3 }, initial_temperature: 1.2, remove_com: false,
    sampler: { kind: "relax", force_tol: 1e-6, energy_tol: 1e-10, max_steps: 5000 },
    sampling: { warmup_steps: 0, thermo_stride: 1, trajectory_stride: 1 }, execution: execution(1024),
  },
};

describe("toRecipeInput", () => {
  it("makes the starter requests", () => {
    expect(input(starterNve)).toEqual({ structureId: "s1", ...NVE });
    expect(input(starterMc)).toEqual({ structureId: "s1", ...MC });
    expect(input(starterRelax)).toEqual({ structureId: "s1", ...RELAX });
    expect(nveExample).toEqual(NVE);
    expect(mcExample).toEqual(MC);
  });

  it("makes requests the submit rules accept for the tutorial structure", () => {
    const built = buildLattice({ kind: "fcc", cells: [4, 4, 4], density: 0.8 });
    if (!built.ok) throw new Error(built.error.message);
    for (const raw of [starterNve, starterMc, starterRelax]) {
      const got = validateRecipe(built.value, input(raw), MATERIALS, []);
      expect(got.ok ? "ok" : got.error.message).toBe("ok");
    }
  });

  it("every field maps", () => {
    expect(input({
      ...starterNve, sigma: "1.1", epsilon: "0.9", cutoff: "2.2", skin: "0.25", cutoffMode: "energy_shift", temperature: "0.7",
      seed: "17", dt: "0.003", steps: "1234", warmup: "56", thermoStride: "7", trajectoryStride: "13", memoryMib: "777", removeCom: false,
    })).toEqual({
      structureId: "s1", action: "md", seed: 17, inputs: [], parameters: {
        model: { kind: "lj_12_6", sigma: 1.1, epsilon: 0.9, cutoff: 2.2, cutoff_mode: "energy_shift" },
        neighbors: { kind: "verlet", skin: 0.25 }, initial_temperature: 0.7, remove_com: false,
        sampler: { kind: "nve", dt: 0.003, steps: 1234 },
        sampling: { warmup_steps: 56, thermo_stride: 7, trajectory_stride: 13 }, execution: execution(777),
      },
    });
    expect(input({
      ...starterMc, temperature: "0.8", moves: "4321", initialStep: "0.15", tuneMoves: false, cutoffMode: "truncate",
      warmup: "321", thermoStride: "11", trajectoryStride: "17",
    })).toEqual({
      structureId: "s1", action: "mc", seed: 1, inputs: [], parameters: {
        model: { ...lj, cutoff_mode: "truncate" }, neighbors: { kind: "direct" }, initial_temperature: 0.8, remove_com: false,
        sampler: { kind: "mc_nvt", temperature: 0.8, moves: 4321, initial_step: 0.15, tune_moves: false },
        sampling: { warmup_steps: 321, thermo_stride: 11, trajectory_stride: 17 }, execution: execution(1024),
      },
    });
    expect(input({ ...starterRelax, forceTol: "2e-5", energyTol: "3e-9", maxSteps: "4567" }).parameters.sampler)
      .toEqual({ kind: "relax", force_tol: 2e-5, energy_tol: 3e-9, max_steps: 4567 });
  });

  it("names the field of a text that is no finite number", () => {
    const got = toRecipeInput({ ...starterNve, dt: "1e999", steps: "1.5" }, "s1");
    expect(got.ok ? [] : got.error.map((i) => i.path)).toEqual(["/sampler/dt", "/sampler/steps"]);
  });

  it("ignores a bad text in a field the ensemble does not show", () => {
    expect(toRecipeInput({ ...starterMc, dt: "x", skin: "x" }, "s1").ok).toBe(true);
  });
});

it("hides time and neighbor fields for Monte Carlo", () => {
  const fields = visibleFields("mc");
  for (const name of ["dt", "steps", "skin", "neighbors"] as const) expect(fields.has(name)).toBe(false);
  expect(fields.has("moves")).toBe(true);
});

describe("submitFlow", () => {
  const ok = (value: unknown): Reply => ({ ok: true, value });
  const error = { code: "scientific_validation" as const, status: 422, traceId: "t", message: "m", recoverable: false, issues: [] };
  const body = input(starterNve);
  const flow = submitFlow("p", body, "key");

  it("creates the recipe, then the job, and ends at the run", () => {
    expect(flow([])).toEqual({ effect: { call: "createRecipe", args: ["p", body] } });
    expect(flow([ok(recipeRevision)])).toEqual({
      effect: { call: "submitJob", args: ["p", { recipeId: recipeRevision.id, live: true }, { idempotencyKey: "key" }] },
    });
    expect(flow([ok(recipeRevision), ok(jobResponse)])).toEqual({ done: { to: `/materials/runs/${jobResponse.attempt.id}` } });
  });

  it("stops on an error", () => {
    expect(flow([{ ok: false, error }])).toEqual({ error });
    expect(flow([ok(recipeRevision), { ok: false, error }])).toEqual({ error });
  });
});
