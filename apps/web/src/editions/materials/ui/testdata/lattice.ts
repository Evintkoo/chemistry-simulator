import type { MaterialsStructure } from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";

export function lattice(cells = 1): MaterialsStructure {
  const built = buildLattice({ kind: "fcc", cells: [cells, cells, cells], density: 0.8 });
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}
