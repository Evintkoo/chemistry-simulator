// Ordering matches mat.structure.build: ix, iy, iz, then the basis atom innermost; ids 1..N.
import type { MaterialsStructure } from "@bstudio/contracts";
import { err, ok } from "../base/index.ts";
import type { DomainError, Result } from "../base/index.ts";
import { MAX_MATERIALS_ATOMS } from "./validate.ts";

export type LatticeKind = "sc" | "bcc" | "fcc";
export type LatticeSpec = { kind: LatticeKind; cells: [number, number, number]; density: number };

const BASIS: Record<LatticeKind, readonly (readonly [number, number, number])[]> = {
  sc: [[0, 0, 0]],
  bcc: [[0, 0, 0], [0.5, 0.5, 0.5]],
  fcc: [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]],
};

function refuse(path: string, code: string, message: string): Result<never, DomainError> {
  return err({ code: "scientific_validation", message, issues: [{ path, code, message }] });
}

export function buildLattice(spec: LatticeSpec): Result<MaterialsStructure, DomainError> {
  const { kind, cells, density } = spec;
  const basis = BASIS[kind];
  if (cells.length !== 3 || !cells.every((c) => Number.isSafeInteger(c) && c >= 1)) {
    return refuse("/cells", "invalid_cells", "each replica count must be an integer of at least 1");
  }
  if (!(density > 0 && Number.isFinite(density))) return refuse("/density", "invalid_density", "density must be positive");
  const count = cells[0] * cells[1] * cells[2] * basis.length;
  if (count > MAX_MATERIALS_ATOMS) return refuse("/cells", "atom_count", `${count} atoms; at most ${MAX_MATERIALS_ATOMS} are allowed`);
  const a = Math.cbrt(basis.length / density);
  const cell: [number, number, number] = [cells[0] * a, cells[1] * a, cells[2] * a];
  if (!cell.every((edge) => edge > 0 && Number.isFinite(edge))) return refuse("/density", "invalid_density", "density gives no finite cell");
  const positions: [number, number, number][] = [];
  for (let ix = 0; ix < cells[0]; ix++) {
    for (let iy = 0; iy < cells[1]; iy++) {
      for (let iz = 0; iz < cells[2]; iz++) {
        for (const [x, y, z] of basis) positions.push([(ix + x) * a, (iy + y) * a, (iz + z) * a]);
      }
    }
  }
  return ok({
    schema: "structure.materials/1",
    cell,
    species: ["A"],
    mass: 1,
    atoms: {
      ids: positions.map((_, i) => i + 1),
      species_index: positions.map(() => 0),
      positions,
      images: positions.map(() => [0, 0, 0]),
    },
    provenance: { kind: "lattice", params: { kind, cells: [...cells], density }, parent_sha256: null },
  } as MaterialsStructure);
}
