/** Rows of the orbital table. `index` is the 1-based number on screen; `orbital_index` in a config is index - 1. */
export function orbitalRows(energies: Float64Array, nOcc: number): { index: number; energy: number; occupancy: 0 | 2 }[] {
  return Array.from(energies, (energy, i) => ({ index: i + 1, energy, occupancy: i < nOcc ? 2 : 0 }));
}
