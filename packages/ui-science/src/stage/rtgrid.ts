/** A uniform grid over spheres, laid out flat so that a shader can walk a ray through it. */
export type Grid = {
  readonly origin: readonly [number, number, number];
  readonly cell: number;
  readonly dims: readonly [number, number, number];
  /** Per cell (x fastest): first item and how many. */
  readonly cells: Float32Array;
  /** Sphere indices, cell by cell. */
  readonly items: Float32Array;
};

const MAX_DIM = 40;
/** How far the shader walks: a diagonal through the largest grid crosses up to three times its side. */
export const MAX_STEPS = 3 * MAX_DIM + 4;
/** How many spheres of one cell the shader looks at. */
export const MAX_PER_CELL = 64;

export function buildGrid(positions: Float32Array, radius: Float32Array): Grid {
  const count = radius.length;
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let largest = 0;
  for (let i = 0; i < count; i += 1) {
    const r = radius[i]!;
    largest = Math.max(largest, r);
    for (let d = 0; d < 3; d += 1) {
      low[d] = Math.min(low[d]!, positions[3 * i + d]! - r);
      high[d] = Math.max(high[d]!, positions[3 * i + d]! + r);
    }
  }
  if (count === 0) {
    low.fill(0);
    high.fill(1);
    largest = 0.5;
  }
  const span = Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!);
  const cell = Math.max(2.1 * largest, span / MAX_DIM, 1e-6);
  const dims = [0, 1, 2].map((d) => Math.max(1, Math.ceil((high[d]! - low[d]!) / cell))) as [number, number, number];
  const [nx, ny, nz] = dims;

  const range = (i: number, d: number): [number, number] => {
    const p = positions[3 * i + d]!;
    const r = radius[i]!;
    const at = (v: number) => Math.min(Math.max(Math.floor((v - low[d]!) / cell), 0), dims[d]! - 1);
    return [at(p - r), at(p + r)];
  };
  const each = (visit: (c: number, i: number) => void) => {
    for (let i = 0; i < count; i += 1) {
      const [x0, x1] = range(i, 0);
      const [y0, y1] = range(i, 1);
      const [z0, z1] = range(i, 2);
      for (let z = z0; z <= z1; z += 1) {
        for (let y = y0; y <= y1; y += 1) {
          for (let x = x0; x <= x1; x += 1) visit((z * ny + y) * nx + x, i);
        }
      }
    }
  };

  const cells = new Float32Array(4 * nx * ny * nz);
  each((c) => (cells[4 * c + 1]! += 1));
  let total = 0;
  for (let c = 0; c < nx * ny * nz; c += 1) {
    cells[4 * c] = total;
    total += cells[4 * c + 1]!;
    cells[4 * c + 1] = 0;
  }
  const items = new Float32Array(4 * Math.max(total, 1));
  each((c, i) => {
    items[4 * (cells[4 * c]! + cells[4 * c + 1]!)] = i;
    cells[4 * c + 1]! += 1;
  });
  return { origin: [low[0]!, low[1]!, low[2]!], cell, dims, cells, items };
}
