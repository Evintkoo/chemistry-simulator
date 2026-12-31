// The setup of a molecule run: what it was made from and what differs now.
import type { QuantumStructure } from "@bstudio/contracts";
import { canonical } from "../../../features/comparison/model/names.ts";
import { MOLECULES, presetOf } from "./molecules.ts";
import type { QcRaw } from "./starter.ts";

export type MolSetup = { readonly structure: QuantumStructure; readonly raw: QcRaw };

export const BASIS_WORDS: Record<string, string> = { "sto-3g": "Quick (STO-3G)", "6-31g": "Better (6-31G)" };

export const moleculeName = (s: QuantumStructure): string =>
  MOLECULES.find((m) => m.id === presetOf(s))?.name ?? "Your own molecule";

type Config = {
  readonly seed?: number | null; readonly structure: unknown; readonly basis?: unknown; readonly scf?: unknown;
  readonly integrals?: unknown; readonly algebra?: unknown; readonly execution?: unknown;
  readonly [key: string]: unknown;
};

export function molSetupFromConfig(config: Config): MolSetup {
  const part = (value: unknown) => (value ?? {}) as Record<string, unknown>;
  const scf = part(config.scf);
  const integrals = part(config.integrals);
  const text = (value: unknown) => String(value ?? "");
  return {
    structure: config.structure as QuantumStructure,
    raw: {
      basis: text(part(config.basis).name), seed: text(config.seed ?? 1),
      energyTol: text(scf.energy_tol_hartree), rmsTol: text(scf.density_rms_tol), residualTol: text(scf.residual_tol),
      maxIterations: text(scf.max_iterations), damping: text(scf.damping), diis: scf.diis === true,
      screening: text(integrals.screening_threshold), provider: (integrals.provider ?? "dense") as QcRaw["provider"],
      overlapThreshold: text(part(config.algebra).overlap_eigenvalue_threshold),
      memoryMib: text(part(config.execution).memory_budget_mib),
    },
  };
}

export const structureChanged = (base: MolSetup, now: MolSetup): boolean =>
  canonical(base.structure) !== canonical(now.structure);

const same = (a: string | boolean, b: string | boolean) => a === b || (typeof a === "string" && a !== "" && Number(a) === Number(b));

/** The old value of everything that differs from the run on screen. */
export function molChanges(base: MolSetup, now: MolSetup): Readonly<Record<string, string>> {
  const was: Record<string, string> = {};
  if (structureChanged(base, now)) was.molecule = moleculeName(base.structure);
  for (const key of Object.keys(base.raw) as (keyof QcRaw)[]) {
    if (!same(now.raw[key], base.raw[key])) was[key] = key === "basis" ? BASIS_WORDS[base.raw.basis] ?? base.raw.basis : String(base.raw[key]);
  }
  return was;
}
