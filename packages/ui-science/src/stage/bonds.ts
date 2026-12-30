const TOLERANCE = 1.2;
const MAX_ATOMS = 2000;

/** Pairs closer than 1.2 times the sum of their covalent radii. Meant for molecules. */
export function findBonds(positions: ArrayLike<number>, covalent: ArrayLike<number>): Uint32Array {
  const pairs: number[] = [];
  const count = covalent.length;
  for (let i = 0; i < count && count <= MAX_ATOMS; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      const limit = TOLERANCE * (covalent[i]! + covalent[j]!);
      const dx = positions[3 * i]! - positions[3 * j]!;
      const dy = positions[3 * i + 1]! - positions[3 * j + 1]!;
      const dz = positions[3 * i + 2]! - positions[3 * j + 2]!;
      if (dx * dx + dy * dy + dz * dz <= limit * limit) pairs.push(i, j);
    }
  }
  return Uint32Array.from(pairs);
}
