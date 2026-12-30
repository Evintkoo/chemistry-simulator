// Upper bounds of the memory and output of a run. Inputs are configs that passed the rules.
import type { ResourceEstimate } from "@bstudio/contracts";
import type { ValidatedRecipe } from "./validate.ts";
import type { AnyConfig, Shell } from "./types.ts";

const MIB = 1048576;
export const WALL_LIMIT_S = 3600;

export function aoCount(atoms: readonly { z: number }[], shells: readonly Shell[]): number {
  let n = 0;
  for (const atom of atoms) {
    for (const shell of shells) if (shell.z === atom.z) n += shell.l === 0 ? 1 : 3;
  }
  return n;
}

const bounded = (bytes: number) => Math.min(bytes, Number.MAX_SAFE_INTEGER);

export function estimateBytes(config: AnyConfig): { memoryBytes: number; outputBytes: number; aoCount: number | null } {
  if (config.edition === "quantum") {
    const n = aoCount(config.structure.atoms as { z: number }[], config.basis!.shells);
    const pairs = (n * (n + 1)) / 2;
    const provider = config.integrals!.provider;
    const eri = provider === "dense" ? 8 * n ** 4 : provider === "packed" ? (8 * pairs * (pairs + 1)) / 2 : 0;
    const grid = config.action === "field" ? 8 * config.grid!.shape[0] * config.grid!.shape[1] * config.grid!.shape[2] : 0;
    return {
      memoryBytes: bounded(64 * MIB + eri + 8 * n * n * 28 + grid),
      outputBytes: bounded(32 * n * n + 8 * MIB + grid),
      aoCount: n,
    };
  }
  const cell = config.structure.cell as number[];
  const atoms = (config.structure.atoms as { ids: number[] }).ids.length;
  const skin = config.neighbors!.kind === "verlet" ? config.neighbors!.skin! : 0;
  const reach = config.model!.cutoff + skin;
  const volume = cell[0] * cell[1] * cell[2];
  const neighbors = Math.ceil(((4 * Math.PI) / 3) * reach ** 3 * (atoms / volume) / 2) + 1;
  // md and mc keep a trajectory; relax keeps one frame and a row per step; analyze keeps neither.
  let frames = 1;
  let rows = 1;
  if (config.action === "md" || config.action === "mc") {
    const steps = config.action === "mc" ? config.sampler!.moves! : config.sampler!.steps!;
    frames = Math.floor(steps / config.sampling!.trajectory_stride) + 1;
    rows = Math.floor(steps / config.sampling!.thermo_stride) + 1;
  } else if (config.action === "relax") {
    rows = config.sampler!.max_steps!;
  }
  let output = 8 * MIB;
  if (config.action === "md" || config.action === "mc") output += frames * (atoms * 36 + 4) + rows * 128 + atoms * 160;
  if (config.action === "relax") output += rows * 64 + atoms * 24;
  return {
    memoryBytes: bounded(16 * MIB + 256 * atoms + 6 * atoms * neighbors + 36 * atoms * frames + 96 * rows),
    outputBytes: bounded(output),
    aoCount: null,
  };
}

export function estimateConfig(config: AnyConfig): ResourceEstimate {
  const { memoryBytes, outputBytes, aoCount } = estimateBytes(config);
  return { memoryMib: Math.ceil(memoryBytes / MIB), outputBytes, wallLimitS: WALL_LIMIT_S, aoCount };
}

export function estimateResources(v: ValidatedRecipe): ResourceEstimate {
  return estimateConfig(v.config as unknown as AnyConfig);
}
