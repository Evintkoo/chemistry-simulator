/** Small inputs for tests and stories. */
import type { StageData } from "../types.ts";

export function liquidData(seq: number): StageData {
  const positions = new Float32Array(3 * 27);
  for (let i = 0; i < 27; i += 1) positions.set([0.6 + (i % 3) * 1.1 + seq * 0.2, 0.6 + (Math.floor(i / 3) % 3) * 1.1, 0.6 + Math.floor(i / 9) * 1.1], 3 * i);
  return {
    kind: "frame",
    frame: {
      header: { seq, kind: "atoms", step: seq, total: 10, cell: [3.6, 3.6, 3.6], scalar_name: "speed", arrays: [{ name: "positions", shape: [27, 3] }, { name: "scalar", shape: [27] }] },
      arrays: { positions, scalar: Float32Array.from({ length: 27 }, (_, i) => i) },
    },
  };
}

const nuclei = [
  { z: 8, xyz_bohr: [0, 0, 0] as const },
  { z: 1, xyz_bohr: [1.81, 0, 0] as const },
  { z: 1, xyz_bohr: [-0.45, 1.75, 0] as const },
];

export const waterData: StageData = { kind: "molecule", unit: "bohr", atoms: nuclei.map((a) => ({ z: a.z, position: a.xyz_bohr })) };

const n = 24;
const h = 8 / (n - 1);
const field = new Float64Array(n * n * n);
for (let i = 0; i < n * n * n; i += 1) {
  const p = [Math.floor(i / n / n), Math.floor(i / n) % n, i % n].map((k) => -4 + k * h);
  for (const a of nuclei) field[i]! += (a.z / 8) * Math.exp(-Math.hypot(p[0]! - a.xyz_bohr[0], p[1]! - a.xyz_bohr[1], p[2]! - a.xyz_bohr[2]) * 2);
}

export const densityData: StageData = {
  kind: "density",
  atoms: nuclei,
  grid: { origin: [-4, -4, -4], axes: [[h, 0, 0], [0, h, 0], [0, 0, h]], shape: [n, n, n] },
  field,
};
