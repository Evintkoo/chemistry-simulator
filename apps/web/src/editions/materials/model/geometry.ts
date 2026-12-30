// Periodic geometry in an orthorhombic cell (plan 02 P1: ties round to even).

export type Vec3 = { readonly x: number; readonly y: number; readonly z: number };

export function roundTiesEven(x: number): number {
  const r = Math.round(x); // ties go up
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** The shortest vector from `a` to a periodic image of `b`. */
export function minImage(a: Vec3, b: Vec3, cell: Vec3): Vec3 {
  const wrap = (d: number, edge: number) => d - edge * roundTiesEven(d / edge);
  return { x: wrap(b.x - a.x, cell.x), y: wrap(b.y - a.y, cell.y), z: wrap(b.z - a.z, cell.z) };
}
