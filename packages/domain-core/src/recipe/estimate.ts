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

// The engine's analysis formula (mat.estimate): the inputs as read, plus what RDF and MSD build from them.
// `inputBytes` is the size of the verified input artifacts, unknown (0) before the input run exists.
function analyzeBytes(definition: AnyConfig["definition"], inputBytes: number): number {
  if (definition?.kind === "rdf") return 16 * MIB + 3 * inputBytes + 64 * definition.bins! + 8 * MIB;
  if (definition?.kind === "msd") return 16 * MIB + 4 * inputBytes;
  return 16 * MIB + inputBytes;
}

export function estimateBytes(config: AnyConfig, inputBytes = 0): { memoryBytes: number; outputBytes: number; aoCount: number | null } {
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
  if (config.action === "analyze") {
    return { memoryBytes: bounded(analyzeBytes(config.definition, inputBytes)), outputBytes: 8 * MIB, aoCount: null };
  }
  // md and mc keep a trajectory; relax keeps one frame and a row per step.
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
  // A kept frame is positions and images; an md frame also holds a 4-byte speed per atom.
  const frameBytes = config.action === "md" ? 40 : 36;
  if (config.action === "md" || config.action === "mc") output += frames * (atoms * frameBytes + 4) + rows * 128 + atoms * 160;
  if (config.action === "relax") output += rows * 64 + atoms * 24;
  return {
    memoryBytes: bounded(16 * MIB + 256 * atoms + 6 * atoms * neighbors + frameBytes * atoms * frames + 96 * rows),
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
