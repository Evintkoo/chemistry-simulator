import type { Grid } from "../marchingTetrahedra.ts";

type Vec = [number, number, number];

export function sample(grid: Grid, f: (x: number, y: number, z: number) => number): Float64Array {
  const [nx, ny, nz] = grid.shape;
  const [a, b, c] = grid.axes;
  const field = new Float64Array(nx * ny * nz);
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      for (let k = 0; k < nz; k += 1) {
        const p = [0, 1, 2].map((d) => grid.origin[d]! + i * a[d]! + j * b[d]! + k * c[d]!) as Vec;
        field[(i * ny + j) * nz + k] = f(...p);
      }
    }
  }
  return field;
}

/** n^3 points over [-2,2]^3. */
export function cube(n: number): Grid {
  const h = 4 / (n - 1);
  return { origin: [-2, -2, -2], axes: [[h, 0, 0], [0, h, 0], [0, 0, h]], shape: [n, n, n] };
}

export const gaussian = (x: number, y: number, z: number) => Math.exp(-(x * x + y * y + z * z));
