// The Lennard-Jones form: its raw texts, what each ensemble shows, and the request they make.
// Ranges and cross-field rules are domain-core's; only "is it a number" is decided here.
import type { Issue, RecipeInput, RecipeRevision, JobResponse } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import type { Flow } from "../../../app/flow.ts";
import { toNumber } from "./latticeForm.ts";
import { templates } from "./templates.ts";

export { starterMc, starterNve, starterRelax } from "./templates.ts";

export type LjRaw = { ensemble: "nve"|"mc"|"relax"; sigma: string; epsilon: string; cutoff: string; skin: string;
  cutoffMode: "truncate"|"energy_shift"|"force_shift"; neighbors: "verlet"|"direct";
  temperature: string; seed: string; dt: string; steps: string; moves: string; initialStep: string; forceTol: string; energyTol: string;
  maxSteps: string; warmup: string; thermoStride: string; trajectoryStride: string; memoryMib: string; removeCom: boolean; tuneMoves: boolean };

type Field = keyof LjRaw;

const SHARED: readonly Field[] = ["ensemble", "sigma", "epsilon", "cutoff", "cutoffMode", "seed", "memoryMib"];
const RUN: readonly Field[] = ["temperature", "warmup", "thermoStride", "trajectoryStride"];

export function visibleFields(e: LjRaw["ensemble"]): ReadonlySet<Field> {
  const own: Record<LjRaw["ensemble"], readonly Field[]> = {
    nve: [...RUN, "neighbors", "skin", "dt", "steps", "removeCom"],
    mc: [...RUN, "moves", "initialStep", "tuneMoves"],
    relax: ["neighbors", "skin", "forceTol", "energyTol", "maxSteps"],
  };
  return new Set([...SHARED, ...own[e]]);
}

/** Where each text ends up in the run config; the form uses these as field ids, so an issue can focus its field. */
export const PATHS: Partial<Record<Field, string>> = {
  sigma: "/model/sigma", epsilon: "/model/epsilon", cutoff: "/model/cutoff", skin: "/neighbors/skin",
  temperature: "/initial_temperature", seed: "/seed", dt: "/sampler/dt", steps: "/sampler/steps", moves: "/sampler/moves",
  initialStep: "/sampler/initial_step", forceTol: "/sampler/force_tol", energyTol: "/sampler/energy_tol",
  maxSteps: "/sampler/max_steps", warmup: "/sampling/warmup_steps", thermoStride: "/sampling/thermo_stride",
  trajectoryStride: "/sampling/trajectory_stride", memoryMib: "/execution/memory_budget_mib",
};

const WHOLE: ReadonlySet<Field> = new Set(["seed", "steps", "moves", "maxSteps", "warmup", "thermoStride", "trajectoryStride", "memoryMib"]);

export function toRecipeInput(raw: LjRaw, structureId: string): Result<RecipeInput, readonly Issue[]> {
  const visible = visibleFields(raw.ensemble);
  const issues: Issue[] = [];
  // A hidden field keeps the template's value, so a text the user cannot see never blocks them.
  const pick = <K extends Field>(key: K): LjRaw[K] => (visible.has(key) ? raw : templates[raw.ensemble])[key];
  const num = (key: "sigma"|"epsilon"|"cutoff"|"skin"|"temperature"|"seed"|"dt"|"steps"|"moves"|"initialStep"|"forceTol"|"energyTol"|"maxSteps"|"warmup"|"thermoStride"|"trajectoryStride"|"memoryMib") => {
    const value = toNumber(pick(key));
    const path = PATHS[key]!;
    if (!Number.isFinite(value)) issues.push({ path, code: "non_finite", message: `${path} is not a finite number` });
    else if (WHOLE.has(key) && !(Number.isSafeInteger(value) && value >= 0)) {
      issues.push({ path, code: "invalid_value", message: `${path} must be a whole number of at least 0` });
    }
    return value;
  };

  const mc = raw.ensemble === "mc";
  const model = { kind: "lj_12_6", sigma: num("sigma"), epsilon: num("epsilon"), cutoff: num("cutoff"), cutoff_mode: raw.cutoffMode };
  // Monte Carlo evaluates pairs directly (FR-5).
  const neighbors = mc || raw.neighbors === "direct" ? { kind: "direct" } : { kind: "verlet", skin: num("skin") };
  const temperature = num("temperature");
  const sampler = raw.ensemble === "nve" ? { kind: "nve", dt: num("dt"), steps: num("steps") }
    : mc ? { kind: "mc_nvt", temperature, moves: num("moves"), initial_step: num("initialStep"), tune_moves: raw.tuneMoves }
    : { kind: "relax", force_tol: num("forceTol"), energy_tol: num("energyTol"), max_steps: num("maxSteps") };
  const sampling = { warmup_steps: num("warmup"), thermo_stride: num("thermoStride"), trajectory_stride: num("trajectoryStride") };
  const execution = { backend: "scalar", threads: 1, memory_budget_mib: num("memoryMib") };
  const seed = num("seed");

  if (issues.length > 0) return err(issues);
  return ok({
    structureId,
    action: raw.ensemble === "nve" ? "md" : raw.ensemble,
    seed,
    parameters: {
      model, neighbors, initial_temperature: temperature, remove_com: raw.ensemble === "nve" && raw.removeCom,
      sampler, sampling, execution,
    },
    inputs: [],
  });
}

export function submitFlow(projectId: string, input: RecipeInput, intentKey: string): Flow<{ to: string }> {
  return (replies) => {
    const [recipe, job] = replies;
    if (!recipe) return { effect: { call: "createRecipe", args: [projectId, input] } };
    if (!recipe.ok) return { error: recipe.error };
    if (!job) {
      // A run a person starts is watched; an analysis has nothing to show while it runs.
      const body = { recipeId: (recipe.value as RecipeRevision).id, ...(input.action === "analyze" ? {} : { live: true }) };
      return { effect: { call: "submitJob", args: [projectId, body, { idempotencyKey: intentKey }] } };
    }
    if (!job.ok) return { error: job.error };
    return { done: { to: `/materials/runs/${(job.value as JobResponse).attempt.id}` } };
  };
}
