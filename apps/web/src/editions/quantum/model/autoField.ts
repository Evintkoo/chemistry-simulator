// The fields one click asks for, with the grid chosen here: the density and the two frontier orbitals.
import type { FieldOptions, OrbitalRow } from "./fieldPage.ts";
import { defaultGrid } from "./fieldRecipe.ts";
import type { Vec3 } from "./elements.ts";

export type Shown = "molecule" | "density" | "homo" | "lumo";

/** Fine enough to look smooth; `defaultGrid` widens it for a large molecule. */
const SPACING = 0.25;

/** The orbital number of each choice, 1-based; null when the run has no such orbital. */
export function frontier(orbitals: readonly OrbitalRow[]): { homo: number | null; lumo: number | null } {
  const occupied = orbitals.filter((o) => o.occupancy > 0);
  return { homo: occupied.at(-1)?.index ?? null, lumo: orbitals.find((o) => o.occupancy === 0)?.index ?? null };
}

export function autoField(shown: Exclude<Shown, "molecule">, nuclei: readonly Vec3[], orbitals: readonly OrbitalRow[]): FieldOptions | null {
  const grid = defaultGrid(nuclei, SPACING);
  if (shown === "density") return { quantity: "density", orbital: 1, grid };
  const orbital = frontier(orbitals)[shown];
  return orbital === null ? null : { quantity: "orbital", orbital, grid };
}

/** Which of the choices a stored field is. */
export function shownOf(field: { quantity: string; orbital: number }, orbitals: readonly OrbitalRow[]): Shown | null {
  if (field.quantity === "density") return "density";
  const { homo, lumo } = frontier(orbitals);
  return field.orbital === homo ? "homo" : field.orbital === lumo ? "lumo" : null;
}
