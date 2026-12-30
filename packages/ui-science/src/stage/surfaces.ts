import type { Mesh } from "@bstudio/contracts";
import type { Grid } from "../fields/marchingTetrahedra.ts";

/** Which isosurfaces a field shows, and how they look. Values are electrons (or amplitude) per bohr^3. */
export type Level = { readonly iso: number; readonly negate: boolean; readonly color: string; readonly opacity: number; readonly label: string };

export function surfaceLevels(signed: boolean, iso: number | null): readonly Level[] {
  if (signed) {
    const at = iso ?? 0.05;
    return [
      { iso: at, negate: false, color: "#F59A4A", opacity: 0.3, label: `+${at} phase` },
      { iso: at, negate: true, color: "#4FA8F0", opacity: 0.3, label: `-${at} phase` },
    ];
  }
  if (iso !== null) return [{ iso, negate: false, color: "#5CC8F5", opacity: 0.24, label: `density ${iso}` }];
  // A faint outer cloud and a denser core.
  return [
    { iso: 0.02, negate: false, color: "#4C8FF0", opacity: 0.13, label: "density 0.02" },
    { iso: 0.15, negate: false, color: "#6FE3E0", opacity: 0.22, label: "density 0.15" },
  ];
}

/**
 * Replaces the triangle normals by the field's own gradient, which shades the surface without facets.
 * Normals point where the field falls; with `negate` the surface belongs to the negative phase.
 */
export function gradientNormals(mesh: Mesh, field: ArrayLike<number>, grid: Grid, negate: boolean): Mesh {
  const [nx, ny, nz] = grid.shape;
  // Rows of the inverse of the axes matrix turn a position into grid coordinates.
  const [a, b, c] = grid.axes;
  const cross = (u: readonly number[], v: readonly number[]) =>
    [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!] as const;
  const determinant = a[0] * cross(b, c)[0] + a[1] * cross(b, c)[1] + a[2] * cross(b, c)[2];
  const inverse = [cross(b, c), cross(c, a), cross(a, b)].map((row) => row.map((x) => x / determinant));

  const clamp = (v: number, high: number) => Math.min(Math.max(v, 0), high);
  const value = (x: number, y: number, z: number) => {
    const i = Math.min(Math.floor(clamp(x, nx - 1)), nx - 2);
    const j = Math.min(Math.floor(clamp(y, ny - 1)), ny - 2);
    const k = Math.min(Math.floor(clamp(z, nz - 1)), nz - 2);
    const fx = clamp(x, nx - 1) - i;
    const fy = clamp(y, ny - 1) - j;
    const fz = clamp(z, nz - 1) - k;
    let sum = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const dx = corner & 1;
      const dy = (corner >> 1) & 1;
      const dz = corner >> 2;
      sum += field[((i + dx) * ny + j + dy) * nz + k + dz]! * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
    }
    return sum;
  };

  const normals = mesh.normals.slice();
  const sign = negate ? 1 : -1;
  for (let v = 0; v < mesh.positions.length; v += 3) {
    const d = [0, 1, 2].map((k) => mesh.positions[v + k]! - grid.origin[k]!);
    const [x, y, z] = inverse.map((row) => row[0]! * d[0]! + row[1]! * d[1]! + row[2]! * d[2]!) as [number, number, number];
    const g = [
      value(x + 0.5, y, z) - value(x - 0.5, y, z),
      value(x, y + 0.5, z) - value(x, y - 0.5, z),
      value(x, y, z + 0.5) - value(x, y, z - 0.5),
    ];
    // The gradient in grid steps, brought back to space by the transposed inverse.
    const n = [0, 1, 2].map((k) => sign * (inverse[0]![k]! * g[0]! + inverse[1]![k]! * g[1]! + inverse[2]![k]! * g[2]!));
    const length = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (length > 0) for (let k = 0; k < 3; k += 1) normals[v + k] = n[k]! / length;
  }
  return { positions: mesh.positions, normals, indices: mesh.indices };
}
