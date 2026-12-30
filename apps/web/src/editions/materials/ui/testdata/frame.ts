import type { SeriesTable, ViewScene } from "@bstudio/contracts";

export const scene: ViewScene = {
  atoms: [
    { id: 1, position: [0, 0, 0], species: "A", colorIndex: 0, radius: 0.4 },
    { id: 2, position: [1, 1, 0], species: "A", colorIndex: 0, radius: 0.4 },
  ],
  cell: [[4, 0, 0], [0, 4, 0], [0, 0, 4]],
  unit: "sigma",
};

export const positions: SeriesTable = {
  x: { id: "id", label: "id", unit: "", values: [1, 2] },
  y: ["x", "y", "z"].map((id, axis) => ({ id, label: id, unit: "sigma", values: scene.atoms.map((a) => a.position[axis]!) })),
};
