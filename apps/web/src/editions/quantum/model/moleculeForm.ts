// The molecule editor's rules. Stored positions are bohr; the unit selector only changes what is shown and typed.
import type { Issue, QuantumStructure, SelectionMeasurementProps, ViewScene } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import { validateStructure } from "@bstudio/domain-core/structure";
import { BOHR_IN_ANGSTROM, displayBonds, elements, toDisplay, type LengthUnit, type Vec3 } from "./elements.ts";

export type Atom = QuantumStructure["atoms"][number];
/** Text the user typed that is not yet a stored value, keyed "<atom id>.<field>". */
export type RawEdits = Readonly<Record<string, string>>;
export type AtomField = "species" | "x" | "y" | "z";

export const emptyMolecule: QuantumStructure = { schema: "structure.quantum/1", atoms: [], charge: 0, multiplicity: 1 };

const issue = (path: string, code: string, message: string): Issue => ({ path, code, message });
const integer = (raw: string): number | null => (/^\s*[+-]?\d+\s*$/.test(raw) ? Number(raw) : null);

export const symbolOf = (z: number): string => elements.find((e) => e.z === z)?.symbol ?? `Z${z}`;

export function electrons(
  zs: readonly number[],
  charge: string,
  multiplicity: string,
): Result<{ nElectrons: number; nOcc: number }, readonly Issue[]> {
  const q = integer(charge);
  if (q === null) return err([issue("/charge", "invalid_value", "the charge must be a whole number")]);
  if (integer(multiplicity) !== 1) {
    return err([issue("/multiplicity", "invalid_value", "only closed shells (multiplicity 1) are supported")]);
  }
  const n = zs.reduce((sum, z) => sum + z, 0) - q;
  if (n <= 0 || n % 2 !== 0) return err([issue("/charge", "invalid_value", `${n} electrons: an even positive number is needed`)]);
  return ok({ nElectrons: n, nOcc: n / 2 });
}

/** The angle at `b` between the directions to `a` and `c`, in degrees. */
export function angleDeg(a: Vec3, b: Vec3, c: Vec3): number {
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]] as const;
  const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]] as const;
  const cross = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
  return (Math.atan2(cross, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) * 180) / Math.PI;
}

export function formIssues(s: QuantumStructure): Issue[] {
  if (s.atoms.length === 0) return [issue("/atoms", "atom_count", "add at least one nucleus")];
  const found = validateStructure(s).filter((i) => i.path !== "/multiplicity");
  const range = s.atoms.flatMap((a, i) =>
    a.z >= 1 && a.z <= 10 ? [] : [issue(`/atoms/${i}/z`, "unsupported", `atom ${a.id}: only H to Ne are supported`)]);
  const count = electrons(s.atoms.map((a) => a.z), String(s.charge), String(s.multiplicity));
  return [...found, ...range, ...(count.ok ? [] : count.error)];
}

/** One typed cell. An unreadable value is refused and the structure stays as it was. */
export function editAtom(
  s: QuantumStructure,
  id: number,
  field: AtomField,
  raw: string,
  unit: LengthUnit,
): Result<QuantumStructure, Issue> {
  let change: (a: Atom) => Atom;
  if (field === "species") {
    const element = elements.find((e) => e.symbol.toLowerCase() === raw.trim().toLowerCase());
    if (!element) return err(issue(`/atoms/${id}/z`, "unsupported", "only H to Ne are supported"));
    change = (a) => ({ ...a, z: element.z });
  } else {
    const value = raw.trim() === "" ? NaN : Number(raw);
    if (!Number.isFinite(value)) return err(issue(`/atoms/${id}/${field}`, "non_finite", "not a finite number"));
    const bohr = unit === "bohr" ? value : value / BOHR_IN_ANGSTROM;
    const axis = field === "x" ? 0 : field === "y" ? 1 : 2;
    change = (a) => {
      const xyz: [number, number, number] = [...a.xyz_bohr];
      xyz[axis] = bohr;
      return { ...a, xyz_bohr: xyz };
    };
  }
  return ok({ ...s, atoms: s.atoms.map((a) => (a.id === id ? change(a) : a)) });
}

/** An id above every id seen, so that a deleted nucleus's id never comes back. */
export function nextAtomId(seen: readonly QuantumStructure[]): number {
  return 1 + Math.max(0, ...seen.flatMap((s) => s.atoms.map((a) => a.id)));
}

export function addAtom(s: QuantumStructure, id: number, z: number, xyzBohr: [number, number, number]): QuantumStructure {
  return { ...s, atoms: [...s.atoms, { id, z, xyz_bohr: xyzBohr }] };
}

export function removeAtoms(s: QuantumStructure, ids: readonly number[]): QuantumStructure {
  return { ...s, atoms: s.atoms.filter((a) => !ids.includes(a.id)) };
}

export function atomRows(s: QuantumStructure, unit: LengthUnit, raw: RawEdits) {
  return s.atoms.map((a) => ({
    id: a.id,
    species: raw[`${a.id}.species`] ?? symbolOf(a.z),
    raw: (["x", "y", "z"] as const).map((axis, i) => raw[`${a.id}.${axis}`] ?? String(toDisplay(a.xyz_bohr[i]!, unit))) as
      [string, string, string],
  }));
}

export function moleculeScene(s: QuantumStructure, unit: LengthUnit): ViewScene {
  return {
    unit,
    cell: null,
    atoms: s.atoms.map((a) => ({
      id: a.id,
      species: symbolOf(a.z),
      position: a.xyz_bohr.map((v) => toDisplay(v, unit)) as [number, number, number],
      colorIndex: a.z - 1,
      radius: toDisplay((elements.find((e) => e.z === a.z)?.covalentRadiusBohr ?? 1) * 0.6, unit),
    })),
  };
}

/** Atom-symbol pairs of the display-only bond guess. */
export function bondLabels(s: QuantumStructure): string[] {
  const atoms = s.atoms.map((a) => ({ id: a.id, z: a.z, pos: a.xyz_bohr }));
  return displayBonds(atoms).map(([i, j]) =>
    `${symbolOf(atoms[i]!.z)}${atoms[i]!.id}–${symbolOf(atoms[j]!.z)}${atoms[j]!.id}`);
}

export type Measurement =
  | { kind: "distance"; bohr: number; angstrom: number }
  | { kind: "angle"; degrees: number }
  | null;

/** Two selected nuclei give a distance; three give the angle at the second one selected. */
export function measure(s: QuantumStructure, selected: readonly number[]): Measurement {
  const picked = selected.flatMap((id) => s.atoms.filter((a) => a.id === id).map((a) => a.xyz_bohr));
  const [a, b, c] = picked;
  if (picked.length === 2) {
    const bohr = Math.hypot(a![0] - b![0], a![1] - b![1], a![2] - b![2]);
    return { kind: "distance", bohr, angstrom: toDisplay(bohr, "angstrom") };
  }
  return picked.length === 3 ? { kind: "angle", degrees: angleDeg(a!, b!, c!) } : null;
}

export function selectionProps(s: QuantumStructure, selected: readonly number[], unit: LengthUnit): SelectionMeasurementProps {
  const m = measure(s, selected);
  return { selectedIds: selected, distance: m?.kind === "distance" ? { value: m[unit], unit } : null };
}
