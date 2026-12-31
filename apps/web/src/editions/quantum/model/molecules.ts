// The built-in molecules of the setup, as client-side constants in bohr.
import type { QuantumStructure } from "@bstudio/contracts";
import { BOHR_IN_ANGSTROM } from "./elements.ts";

export type MoleculeId = "h2" | "water" | "ammonia" | "methane" | "hf";
type Nucleus = readonly [z: number, x: number, y: number, z_: number];

const half = 0.37 / BOHR_IN_ANGSTROM;
const t = 1.1854;

export const MOLECULES: readonly { readonly id: MoleculeId; readonly name: string; readonly nuclei: readonly Nucleus[] }[] = [
  { id: "h2", name: "Hydrogen (H₂)", nuclei: [[1, 0, 0, -half], [1, 0, 0, half]] },
  { id: "water", name: "Water", nuclei: [[8, 0, 0, 0.2217], [1, 0, 1.4309, -0.8867], [1, 0, -1.4309, -0.8867]] },
  { id: "ammonia", name: "Ammonia", nuclei: [[7, 0, 0, 0], [1, 1.771, 0, -0.72], [1, -0.886, 1.534, -0.72], [1, -0.886, -1.534, -0.72]] },
  { id: "methane", name: "Methane", nuclei: [[6, 0, 0, 0], [1, t, t, t], [1, -t, -t, t], [1, -t, t, -t], [1, t, -t, -t]] },
  { id: "hf", name: "Hydrogen fluoride", nuclei: [[9, 0, 0, 0], [1, 0, 0, 1.7328]] },
];

export function moleculeOf(id: MoleculeId): QuantumStructure {
  const found = MOLECULES.find((m) => m.id === id)!;
  return {
    schema: "structure.quantum/1", charge: 0, multiplicity: 1,
    atoms: found.nuclei.map(([z, x, y, zz], i) => ({ id: i + 1, z, xyz_bohr: [x, y, zz] })),
  };
}

export const electronCount = (s: QuantumStructure): number => s.atoms.reduce((n, a) => n + a.z, 0) - s.charge;

const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** The preset a molecule is, told by its atoms and their distances; two atoms keep their name at any bond length. */
export function presetOf(s: QuantumStructure): MoleculeId | null {
  const found = MOLECULES.find((m) => {
    const other = moleculeOf(m.id);
    if (s.charge !== 0 || s.multiplicity !== 1 || s.atoms.length !== other.atoms.length) return false;
    if (s.atoms.some((a, i) => a.z !== other.atoms[i]!.z)) return false;
    return s.atoms.length === 2 || s.atoms.every((a, i) => s.atoms.every((b, j) =>
      Math.abs(distance(a.xyz_bohr, b.xyz_bohr) - distance(other.atoms[i]!.xyz_bohr, other.atoms[j]!.xyz_bohr)) < 1e-3));
  });
  return found?.id ?? null;
}

export function bondAngstrom(s: QuantumStructure): number | null {
  return s.atoms.length === 2 ? distance(s.atoms[0]!.xyz_bohr, s.atoms[1]!.xyz_bohr) * BOHR_IN_ANGSTROM : null;
}

/** Two atoms moved along their axis until they are this far apart. */
export function withBond(s: QuantumStructure, angstrom: number): QuantumStructure {
  const [a, b] = s.atoms as [QuantumStructure["atoms"][number], QuantumStructure["atoms"][number]];
  const now = distance(a.xyz_bohr, b.xyz_bohr);
  const scale = angstrom / BOHR_IN_ANGSTROM / now;
  const at = (atom: typeof a, sign: number): typeof a => ({
    ...atom,
    xyz_bohr: atom.xyz_bohr.map((_, i) =>
      (a.xyz_bohr[i]! + b.xyz_bohr[i]!) / 2 + sign * ((b.xyz_bohr[i]! - a.xyz_bohr[i]!) / 2) * scale) as [number, number, number],
  });
  return { ...s, atoms: [at(a, -1), at(b, 1)] };
}
