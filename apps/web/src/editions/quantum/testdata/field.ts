// A small analytic field for component tests and stories: two Gaussians at the H2 nuclei.
import type { FieldData, OrbitalRow } from "../model/fieldPage.ts";

const shape: [number, number, number] = [9, 9, 9];
const nuclei = [{ id: 1, z: 1, xyz_bohr: [0, 0, -0.7] as [number, number, number] }, { id: 2, z: 1, xyz_bohr: [0, 0, 0.7] as [number, number, number] }];

/** `sign` -1 gives the antibonding shape, with two lobes of opposite sign. */
export function gaussians(sign: 1 | -1): Float64Array {
  return Float64Array.from({ length: 729 }, (_, n) => {
    const at = [Math.floor(n / 81), Math.floor(n / 9) % 9, n % 9].map((i) => i - 4);
    const bell = (z: number) => Math.exp(-(at[0]! ** 2 + at[1]! ** 2 + (at[2]! - z) ** 2) / 2);
    return 0.2 * (bell(-0.7) + sign * bell(0.7));
  });
}

export const density: FieldData = {
  quantity: "density", orbital: 1, grid: { origin: [-4, -4, -4], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shape },
  values: gaussians(1), units: "bohr^-3", integralUnits: "1", integral: 2, min: 0, max: 0.4, nuclei,
  basis: { name: "sto-3g", version: "1" }, method: "rhf", limitations: ["Gas phase."],
};

export const orbital: FieldData = {
  ...density, quantity: "orbital", orbital: 2, values: gaussians(-1), units: "bohr^-3/2", integralUnits: "bohr^3/2", integral: 0, min: -0.2, max: 0.2,
};

export const orbitals: OrbitalRow[] = [{ index: 1, energy: -0.578, occupancy: 2 }, { index: 2, energy: 0.67, occupancy: 0 }];
