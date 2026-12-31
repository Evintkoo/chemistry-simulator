// What a molecule run is called: the line under its title, and the name a simulation takes with a new molecule.
import type { QuantumStructure } from "@bstudio/contracts";
import { BASIS_WORDS, moleculeName } from "./molSetup.ts";
import { MOLECULES, presetOf } from "./molecules.ts";

// Names the app itself hands out, with the number it adds to keep them apart.
const GIVEN = new RegExp(`^(Molecule|Hydrogen molecule|${MOLECULES.map((m) => m.name.replace(/[()]/g, "\\$&")).join("|")})( \\d+)?$`);

/** The name to take when this molecule is run; null leaves the name alone, above all one a person typed. */
export function newName(current: string, was: QuantumStructure, structure: QuantumStructure): string | null {
  if (!GIVEN.test(current) || presetOf(structure) === null || presetOf(structure) === presetOf(was)) return null;
  const name = moleculeName(structure);
  return current.replace(/ \d+$/, "") === name ? null : name;
}

/**
 * Whether nobody but this app has changed the simulation: a person may type the very name of a molecule. Version 1 was
 * never changed; a later version counts only if it is the one the app's own rename left.
 */
export const untouched = (rowVersion: number, ours: number | null): boolean => rowVersion === 1 || rowVersion === ours;

export function runLine(config: { readonly structure?: unknown; readonly basis?: unknown }): string | null {
  const structure = config.structure as QuantumStructure | undefined;
  if (!structure?.atoms) return null;
  const basis = (config.basis as { name?: string } | undefined)?.name;
  return [moleculeName(structure), basis ? BASIS_WORDS[basis] ?? basis : null].filter(Boolean).join(" · ");
}
