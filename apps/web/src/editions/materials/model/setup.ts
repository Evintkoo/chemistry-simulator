// The setup beside the stage: what a run was made from, what differs from it now, and what may be done about it.
import type { AttemptState, MaterialsStructure } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import { buildLattice } from "@bstudio/domain-core/structure";
import { toNumber } from "./latticeForm.ts";
import { visibleFields, type LjRaw } from "./ljForm.ts";
import { templates } from "./templates.ts";

export type BoxSetup = {
  readonly raw: LjRaw;
  readonly atoms: number;
  /** Atoms per σ³, as typed. */
  readonly density: string;
  /** The atoms are no lattice this setup can build: imported or edited by hand. */
  readonly hand: boolean;
};

/** 4n³ for n from 4: the face-centred cubic boxes the stepper offers. */
export const ATOM_COUNTS: readonly number[] = [256, 500, 864, 1372, 2048, 4000];

export const METHOD_WORDS: Record<LjRaw["ensemble"], string> = {
  nve: "Atoms in motion", mc: "Random moves (Monte Carlo)", relax: "Settle to lowest energy",
};

const LENGTH_FIELD = { nve: "steps", mc: "moves", relax: "maxSteps" } as const;

type Config = {
  readonly seed?: number | null;
  readonly structure: unknown;
  readonly model?: unknown; readonly neighbors?: unknown; readonly sampler?: unknown; readonly sampling?: unknown;
  readonly execution?: unknown; readonly initial_temperature?: unknown; readonly remove_com?: unknown;
  readonly [key: string]: unknown;
};

const text = (value: unknown, otherwise: string): string => (typeof value === "number" ? String(value) : otherwise);

function latticeOf(structure: MaterialsStructure): { atoms: number; density: number; hand: boolean } {
  const atoms = structure.atoms.ids.length;
  const [x, y, z] = structure.cell;
  // Twelve figures drop the rounding of the cube root and keep every figure a person typed.
  const density = Number((atoms / (x * y * z)).toPrecision(12));
  const n = Math.round(Math.cbrt(atoms / 4));
  const built = 4 * n ** 3 === atoms ? buildLattice({ kind: "fcc", cells: [n, n, n], density }) : null;
  const same = built?.ok === true && built.value.atoms.positions.every((p, i) =>
    p.every((v, axis) => Math.abs(v - structure.atoms.positions[i]![axis]!) < 1e-6));
  return { atoms, density, hand: !same };
}

export function setupFromConfig(config: Config): BoxSetup {
  const sampler = config.sampler as Record<string, unknown>;
  const ensemble: LjRaw["ensemble"] = sampler.kind === "mc_nvt" ? "mc" : sampler.kind === "relax" ? "relax" : "nve";
  const t = templates[ensemble];
  const model = (config.model ?? {}) as Record<string, unknown>;
  const neighbors = (config.neighbors ?? {}) as Record<string, unknown>;
  const sampling = (config.sampling ?? {}) as Record<string, unknown>;
  const execution = (config.execution ?? {}) as Record<string, unknown>;
  const raw: LjRaw = {
    ...t,
    sigma: text(model.sigma, t.sigma), epsilon: text(model.epsilon, t.epsilon), cutoff: text(model.cutoff, t.cutoff),
    cutoffMode: (model.cutoff_mode as LjRaw["cutoffMode"] | undefined) ?? t.cutoffMode,
    neighbors: (neighbors.kind as LjRaw["neighbors"] | undefined) ?? t.neighbors,
    skin: text(neighbors.skin, t.skin),
    temperature: text(config.initial_temperature, t.temperature),
    seed: text(config.seed, t.seed),
    dt: text(sampler.dt, t.dt), steps: text(sampler.steps, t.steps), moves: text(sampler.moves, t.moves),
    initialStep: text(sampler.initial_step, t.initialStep), forceTol: text(sampler.force_tol, t.forceTol),
    energyTol: text(sampler.energy_tol, t.energyTol), maxSteps: text(sampler.max_steps, t.maxSteps),
    warmup: text(sampling.warmup_steps, t.warmup), thermoStride: text(sampling.thermo_stride, t.thermoStride),
    trajectoryStride: text(sampling.trajectory_stride, t.trajectoryStride),
    memoryMib: text(execution.memory_budget_mib, t.memoryMib),
    removeCom: typeof config.remove_com === "boolean" && ensemble === "nve" ? config.remove_com : t.removeCom,
    tuneMoves: typeof sampler.tune_moves === "boolean" ? sampler.tune_moves : t.tuneMoves,
  };
  const found = latticeOf(config.structure as MaterialsStructure);
  return { raw, atoms: found.atoms, density: String(found.density), hand: found.hand };
}

export const lengthOf = (s: BoxSetup): string => s.raw[LENGTH_FIELD[s.raw.ensemble]];

export const withLength = (s: BoxSetup, length: string): BoxSetup =>
  ({ ...s, raw: { ...s.raw, [LENGTH_FIELD[s.raw.ensemble]]: length } });

export function withMethod(s: BoxSetup, ensemble: LjRaw["ensemble"]): BoxSetup {
  const { sigma, epsilon, cutoff, cutoffMode, seed, temperature, memoryMib } = s.raw;
  return { ...s, raw: { ...templates[ensemble], sigma, epsilon, cutoff, cutoffMode, seed, temperature, memoryMib } };
}

const same = (a: string | boolean, b: string | boolean): boolean => {
  if (a === b) return true;
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = toNumber(a);
  return Number.isFinite(x) && x === toNumber(b);
};

/** The old value of everything that differs from the run on screen; an empty record means unchanged. */
export function changesOf(base: BoxSetup, now: BoxSetup): Readonly<Record<string, string>> {
  const was: Record<string, string> = {};
  if (base.hand && !now.hand) was.atoms = `${base.atoms}, edited by hand`;
  else if (now.atoms !== base.atoms) was.atoms = String(base.atoms);
  if (!same(now.density, base.density)) was.density = base.density;
  if (now.raw.ensemble !== base.raw.ensemble) was.method = METHOD_WORDS[base.raw.ensemble];
  if (!same(lengthOf(now), lengthOf(base))) was.length = lengthOf(base);
  const main = new Set<keyof LjRaw>(["ensemble", "steps", "moves", "maxSteps"]);
  for (const field of visibleFields(now.raw.ensemble)) {
    if (!main.has(field) && !same(now.raw[field], base.raw[field])) was[field] = String(base.raw[field]);
  }
  return was;
}

/** The new atoms, or null while the ones of the run still serve. */
export function structureFor(base: BoxSetup, now: BoxSetup): Result<MaterialsStructure, { message: string }> | null {
  if (now.hand === base.hand && now.atoms === base.atoms && same(now.density, base.density)) return null;
  const n = Math.round(Math.cbrt(now.atoms / 4));
  return buildLattice({ kind: "fcc", cells: [n, n, n], density: toNumber(now.density) });
}

export type SetupAction = "again" | "changes" | "stop" | "update" | "after" | "keep";

export function setupActions(state: AttemptState, changed: boolean): { primary: SetupAction | null; secondary: SetupAction | null } {
  if (state === "queued") return changed ? { primary: "update", secondary: "keep" } : { primary: null, secondary: null };
  if (state === "starting" || state === "running") {
    return changed ? { primary: "stop", secondary: "after" } : { primary: null, secondary: null };
  }
  // A run that is stopping or storing cannot be stopped again; a new one simply waits its turn.
  const ending = state === "cancelling" || state === "finalizing";
  return { primary: changed ? "changes" : ending ? null : "again", secondary: null };
}

/** How long the preview takes at Normal speed, which plays 600 steps a second. */
export const previewSeconds = (s: BoxSetup): number => Math.round(toNumber(lengthOf(s)) / 600);

export const previewWords = (seconds: number): string =>
  (seconds < 90 ? `${seconds} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds / 3600)} h`);
