// Plain words for runs: what was done, when, and the few numbers that answer "what came out?".
import type { ResultManifest } from "@bstudio/contracts";

const ACTIONS: Record<string, string> = {
  md: "Molecular dynamics",
  mc: "Monte Carlo",
  relax: "Energy minimisation",
  analyze: "Analysis",
  scf: "Electronic structure",
  field: "Density and orbitals",
};

export const actionWords = (action: string): string => ACTIONS[action] ?? action;

export const whenWords = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export type KeyResult = { readonly label: string; readonly value: number; readonly unit: string };

// In order of interest; a run has only some of these.
const KEY: readonly (readonly [string, string])[] = [
  ["e_total", "Total energy"],
  ["iterations", "Iterations"],
  ["temperature_mean", "Mean temperature"],
  ["potential_mean", "Mean potential energy"],
  ["pressure_mean", "Mean pressure"],
  ["energy_potential_final", "Final potential energy"],
  ["acceptance_ratio", "Moves accepted"],
  ["grid_integral", "Electrons on the grid"],
  ["max", "Largest value"],
];

const UNITS: Record<string, string> = {
  "1": "", epsilon: "ε", sigma: "σ", "epsilon/k_B": "ε/kB", "epsilon/sigma^3": "ε/σ³", "bohr^-3": "per bohr³",
};

export function keyResults(manifest: ResultManifest | null, limit = 3): KeyResult[] {
  const summary = (manifest?.summary ?? {}) as Record<string, { value: number; units: string } | string[] | undefined>;
  return KEY.flatMap(([key, label]) => {
    const entry = summary[key];
    return entry && !Array.isArray(entry) ? [{ label, value: entry.value, unit: UNITS[entry.units] ?? entry.units }] : [];
  }).slice(0, limit);
}
