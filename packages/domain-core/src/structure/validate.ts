// Semantic rules of a canonical structure (its JSON shape is the contract schema's job).
import type { CanonicalStructure, Issue, MaterialsStructure, QuantumStructure } from "@bstudio/contracts";

export const MAX_MATERIALS_ATOMS = 32768;
export const MAX_QUANTUM_ATOMS = 64;
/** The engine's atom ids are u32, its image counts i32, and it wraps at most this many boxes away. */
const MAX_ID = 4294967295;
const MAX_WRAP = 1e6;
export const MIN_MATERIALS_DISTANCE = 1e-8; // sigma
export const MIN_NUCLEAR_DISTANCE = 0.1; // bohr
/** Per coordinate. Farther out, the quantum engine loses the accuracy of the energy; it refuses the same. */
export const MAX_COORDINATE = 1e6; // bohr
export const FAR_ATOM_MESSAGE = "An atom is too far from the origin: coordinates may be at most 1,000,000 bohr.";

/** The index of the first atom with a coordinate beyond the limit, or -1. */
export const farAtom = (positions: readonly (readonly number[])[]): number =>
  positions.findIndex((p) => p.some((x) => Math.abs(x) > MAX_COORDINATE));

type Vec3 = readonly number[];

/**
 * First pair closer than `limit`, or null. Atoms are binned so that only neighbouring bins are compared.
 * With `cell` the box is periodic (positions wrapped, minimum image); without it the space is open.
 */
export function closePair(positions: readonly Vec3[], limit: number, cell: Vec3 | null): [number, number] | null {
  // Bins are never narrower than `limit`; the cap keeps the number of bins small for tiny limits.
  const count = cell === null ? null : cell.map((edge) => Math.max(1, Math.min(32, Math.floor(edge / limit))));
  const width = cell === null || count === null ? [limit, limit, limit] : cell.map((edge, a) => edge / count[a]);
  const wrap = (k: number, a: number) => (count === null ? k : ((k % count[a]) + count[a]) % count[a]);
  const bins = new Map<string, number[]>();
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const home = [0, 1, 2].map((a) => Math.floor(p[a] / width[a]));
    const near = new Set<string>(); // a set, because with fewer than 3 bins the neighbours repeat
    for (const x of [-1, 0, 1]) {
      for (const y of [-1, 0, 1]) {
        for (const z of [-1, 0, 1]) near.add(`${wrap(home[0] + x, 0)} ${wrap(home[1] + y, 1)} ${wrap(home[2] + z, 2)}`);
      }
    }
    for (const key of near) {
      for (const j of bins.get(key) ?? []) {
        let square = 0;
        for (let a = 0; a < 3; a++) {
          let d = p[a] - positions[j][a];
          if (cell !== null) d -= Math.round(d / cell[a]) * cell[a];
          square += d * d;
        }
        if (square < limit * limit) return [j, i];
      }
    }
    const own = `${wrap(home[0], 0)} ${wrap(home[1], 1)} ${wrap(home[2], 2)}`;
    const bin = bins.get(own);
    if (bin === undefined) bins.set(own, [i]);
    else bin.push(i);
  }
  return null;
}

const MAX_ATOMIC_NUMBER = 10;

const issue = (path: string, code: string, message: string): Issue => ({ path, code, message });

const int32 = (v: number) => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;

const finite3 = (v: readonly number[]) => v.length === 3 && v.every(Number.isFinite);

function idIssues(ids: readonly number[], path: string): Issue[] {
  if (!ids.every((id) => Number.isInteger(id) && id > 0)) return [issue(path, "invalid_id", "atom ids must be positive integers")];
  return new Set(ids).size === ids.length ? [] : [issue(path, "duplicate_id", "atom ids must be unique")];
}

function materialsIssues(s: MaterialsStructure): Issue[] {
  const { ids, species_index, positions, images } = s.atoms;
  const n = ids.length;
  if (n < 1 || n > MAX_MATERIALS_ATOMS) return [issue("/atoms", "atom_count", `1 to ${MAX_MATERIALS_ATOMS} atoms are allowed`)];
  if (species_index.length !== n || positions.length !== n || images.length !== n) {
    return [issue("/atoms", "length_mismatch", "atom arrays differ in length")];
  }
  const issues = idIssues(ids, "/atoms/ids");
  if (ids.some((id) => id > MAX_ID)) issues.push(issue("/atoms/ids", "invalid_id", `atom ids must be at most ${MAX_ID}`));
  if (s.species.length !== 1 || species_index.some((k) => k !== 0)) {
    issues.push(issue("/species", "single_species", "exactly one species with index 0 is supported"));
  }
  if (!(s.mass > 0 && Number.isFinite(s.mass))) issues.push(issue("/mass", "invalid_mass", "mass must be positive"));
  const cellOk = finite3(s.cell) && s.cell.every((edge) => edge > 0);
  if (!cellOk) issues.push(issue("/cell", "invalid_cell", "the cell needs three finite positive edges"));
  const positionsOk = positions.every(finite3);
  if (!positionsOk) issues.push(issue("/atoms/positions", "non_finite", "positions must be finite"));
  const imagesOk = images.every((v) => v.length === 3 && v.every(int32));
  if (!imagesOk) issues.push(issue("/atoms/images", "invalid_image", "images must be 32-bit integers"));
  if (cellOk && positionsOk) {
    // The engine wraps each position into the cell and adds the boxes crossed to the image.
    const wrappable = positions.every((p, i) => p.every((x, a) => {
      const boxes = Math.floor(x / s.cell[a]);
      return Math.abs(boxes) < MAX_WRAP && (!imagesOk || int32(images[i][a] + boxes));
    }));
    if (!wrappable) issues.push(issue("/atoms/positions", "out_of_range", "a position is too far outside the cell"));
    const pair = closePair(positions, MIN_MATERIALS_DISTANCE, s.cell);
    if (pair !== null) {
      issues.push(issue("/atoms/positions", "overlapping_atoms", `atoms ${ids[pair[0]]} and ${ids[pair[1]]} overlap`));
    }
  }
  return issues;
}

function quantumIssues(s: QuantumStructure): Issue[] {
  const n = s.atoms.length;
  if (n < 1 || n > MAX_QUANTUM_ATOMS) return [issue("/atoms", "atom_count", `1 to ${MAX_QUANTUM_ATOMS} atoms are allowed`)];
  const issues = idIssues(s.atoms.map((a) => a.id), "/atoms");
  if (!s.atoms.every((a) => Number.isInteger(a.z) && a.z > 0)) {
    issues.push(issue("/atoms", "invalid_element", "atomic numbers must be positive integers"));
  } else {
    // The basis sets and the restricted method cover closed-shell molecules of H to Ne only.
    const heavy = s.atoms.findIndex((a) => a.z > MAX_ATOMIC_NUMBER);
    if (heavy !== -1) issues.push(issue(`/atoms/${heavy}/z`, "unsupported_element", "elements up to neon are supported"));
  }
  const positions = s.atoms.map((a) => a.xyz_bohr);
  if (!positions.every(finite3)) {
    issues.push(issue("/atoms", "non_finite", "positions must be finite"));
  } else {
    const far = farAtom(positions);
    if (far !== -1) issues.push(issue(`/atoms/${far}`, "coordinate_range", FAR_ATOM_MESSAGE));
    const pair = closePair(positions, MIN_NUCLEAR_DISTANCE, null);
    if (pair !== null) {
      issues.push(issue("/atoms", "overlapping_atoms", `nuclei ${s.atoms[pair[0]].id} and ${s.atoms[pair[1]].id} are closer than ${MIN_NUCLEAR_DISTANCE} bohr`));
    }
  }
  const electrons = s.atoms.reduce((sum, a) => sum + a.z, 0) - s.charge;
  const unpaired = s.multiplicity - 1;
  if (!Number.isInteger(s.charge) || !Number.isInteger(unpaired) || unpaired < 0 || electrons < unpaired || (electrons - unpaired) % 2 !== 0) {
    issues.push(issue("/multiplicity", "electron_parity", `${electrons} electrons cannot have multiplicity ${s.multiplicity}`));
  } else if (s.multiplicity !== 1) {
    issues.push(issue("/multiplicity", "unsupported_multiplicity", "only closed-shell singlets are supported"));
  }
  return issues;
}

export function validateStructure(s: CanonicalStructure): Issue[] {
  return s.schema === "structure.materials/1" ? materialsIssues(s as MaterialsStructure) : quantumIssues(s as QuantumStructure);
}
