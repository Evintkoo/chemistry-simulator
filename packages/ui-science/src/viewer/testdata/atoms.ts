import type { Atom, ViewScene } from "@bstudio/contracts";

export function atom(id: number, position: [number, number, number] = [0, 0, 0]): Atom {
  return { id, position, species: "Ar", colorIndex: 0, radius: 0.5 };
}

export const scene = (atoms: readonly Atom[]): ViewScene => ({ atoms, cell: null, unit: "sigma" });
