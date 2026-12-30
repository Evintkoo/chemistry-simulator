// The elements the edition offers (H to Ne) and the display-only bond guess.
import constants from "@bstudio/contracts/constants.json" with { type: "json" };

export type Vec3 = readonly [number, number, number];
export type LengthUnit = "bohr" | "angstrom";

export const BOHR_IN_ANGSTROM: number = constants.bohr_in_angstrom;

export function toDisplay(bohr: number, unit: LengthUnit): number {
  return unit === "bohr" ? bohr : bohr * BOHR_IN_ANGSTROM;
}

// Covalent radii from B. Cordero et al., "Covalent radii revisited", Dalton Trans. 2008, 2832-2838,
// in angstrom (carbon: sp3), converted here to bohr.
const radius = (angstrom: number) => angstrom / BOHR_IN_ANGSTROM;

export const elements: readonly { z: number; symbol: string; covalentRadiusBohr: number }[] = [
  { z: 1, symbol: "H", covalentRadiusBohr: radius(0.31) },
  { z: 2, symbol: "He", covalentRadiusBohr: radius(0.28) },
  { z: 3, symbol: "Li", covalentRadiusBohr: radius(1.28) },
  { z: 4, symbol: "Be", covalentRadiusBohr: radius(0.96) },
  { z: 5, symbol: "B", covalentRadiusBohr: radius(0.84) },
  { z: 6, symbol: "C", covalentRadiusBohr: radius(0.76) },
  { z: 7, symbol: "N", covalentRadiusBohr: radius(0.71) },
  { z: 8, symbol: "O", covalentRadiusBohr: radius(0.66) },
  { z: 9, symbol: "F", covalentRadiusBohr: radius(0.57) },
  { z: 10, symbol: "Ne", covalentRadiusBohr: radius(0.58) },
];

/** Index pairs closer than 1.2 times the sum of covalent radii. A display guess: no bond order is computed. */
export function displayBonds(atoms: readonly { id: number; z: number; pos: Vec3 }[]): readonly [number, number][] {
  const radiusOf = (z: number) => elements.find((e) => e.z === z)?.covalentRadiusBohr ?? 0;
  const bonds: [number, number][] = [];
  atoms.forEach((a, i) => {
    atoms.slice(i + 1).forEach((b, k) => {
      const distance = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
      if (distance < 1.2 * (radiusOf(a.z) + radiusOf(b.z))) bonds.push([i, i + 1 + k]);
    });
  });
  return bonds;
}
