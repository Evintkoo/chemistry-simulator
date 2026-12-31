/**
 * How much of the surrounding light reaches each atom of a crowd. Screen space occlusion only knows close
 * neighbors; this looks through the whole system, so that the inside of a liquid goes dark.
 */

/** Toward the faces and corners of a cube. */
const DIRECTIONS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((b) => [b & 1 ? 0.577 : -0.577, b & 2 ? 0.577 : -0.577, b & 4 ? 0.577 : -0.577] as const),
];
const MAX_CELLS = 64;

/**
 * Writes [N,4] into `out`: the mean direction the light comes from (xyz) and the openness (w, 1 in the
 * open, near 0 deep inside).
 */
export function openness(positions: Float32Array, radius: Float32Array, out: Float32Array): void {
  const count = radius.length;
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let mean = 0;
  for (let i = 0; i < count; i += 1) {
    mean += radius[i]! / count;
    for (let d = 0; d < 3; d += 1) {
      low[d] = Math.min(low[d]!, positions[3 * i + d]!);
      high[d] = Math.max(high[d]!, positions[3 * i + d]!);
    }
  }
  if (count === 0) return;
  const span = Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!);
  const cell = Math.max(2.8 * mean, span / (MAX_CELLS - 3), 1e-6);
  const [nx, ny, nz] = [0, 1, 2].map((d) => Math.floor((high[d]! - low[d]!) / cell) + 3) as [number, number, number];
  // The share of each cell that is filled by atoms, shared out between the eight cells around each.
  const filled = new Float32Array(nx * ny * nz);
  const at = (d: number, i: number) => (positions[3 * i + d]! - low[d]!) / cell + 0.5;
  for (let i = 0; i < count; i += 1) {
    const volume = (4.19 * radius[i]! ** 3) / cell ** 3;
    const [x, y, z] = [at(0, i), at(1, i), at(2, i)];
    const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    for (let c = 0; c < 8; c += 1) {
      const [dx, dy, dz] = [c & 1, (c >> 1) & 1, c >> 2];
      const share = (dx ? x - ix : 1 - x + ix) * (dy ? y - iy : 1 - y + iy) * (dz ? z - iz : 1 - z + iz);
      filled[((ix + dx) * ny + iy + dy) * nz + iz + dz]! += volume * share;
    }
  }
  // Light lost per length: the cross sections of the atoms in the way.
  const loss = (cell * 0.75) / mean;
  for (let i = 0; i < count; i += 1) {
    let total = 0;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (const [dx, dy, dz] of DIRECTIONS) {
      let x = at(0, i) + dx;
      let y = at(1, i) + dy;
      let z = at(2, i) + dz;
      let depth = 0;
      while (x >= 0 && y >= 0 && z >= 0 && x < nx - 1 && y < ny - 1 && z < nz - 1 && depth * loss < 4) {
        depth += filled[(Math.round(x) * ny + Math.round(y)) * nz + Math.round(z)]!;
        x += dx;
        y += dy;
        z += dz;
      }
      const reach = Math.exp(-depth * loss);
      total += reach;
      bx += dx * reach;
      by += dy * reach;
      bz += dz * reach;
    }
    const open = Math.min(total / DIRECTIONS.length / 0.62, 1) ** 1.7;
    const n = total || 1;
    out[4 * i] = bx / n;
    out[4 * i + 1] = by / n;
    out[4 * i + 2] = bz / n;
    out[4 * i + 3] = Math.max(open, 0.06);
  }
}
