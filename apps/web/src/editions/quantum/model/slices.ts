// One plane of a field: values, colours and CSV. Fields are indexed (i*ny+j)*nz+k.
import { densityColor, orbitalColors } from "@bstudio/design-tokens";
import type { Grid } from "@bstudio/ui-science";

export type Axis = 0 | 1 | 2;
export type Shape = [number, number, number];
export type Slice = { width: number; height: number; values: Float64Array };

export const AXIS_NAMES = ["x", "y", "z"] as const;

/** The two axes left in the plane: rows run along the first, columns along the second. */
export const planeAxes = (axis: Axis): [Axis, Axis] => (axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1]);

/** Grid indices of the point at (row, column) of a slice. */
export function sliceIndex(axis: Axis, index: number, row: number, column: number): [number, number, number] {
  const [first, second] = planeAxes(axis);
  const at: [number, number, number] = [0, 0, 0];
  at[axis] = index;
  at[first] = row;
  at[second] = column;
  return at;
}

export function sliceValues(field: Float64Array, shape: Shape, axis: Axis, index: number): Slice {
  const [first, second] = planeAxes(axis);
  const height = shape[first];
  const width = shape[second];
  const values = new Float64Array(width * height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const [i, j, k] = sliceIndex(axis, index, row, column);
      values[row * width + column] = field[(i * shape[1] + j) * shape[2] + k]!;
    }
  }
  return { width, height, values };
}

const rgb = (hex: string): [number, number, number] =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];

/** RGBA per value: the legend colour of its sign, opacity proportional to its size. */
export function sliceColors(values: Float64Array, signed: boolean, max: number, theme: "light" | "dark"): Uint8ClampedArray {
  const lobes = orbitalColors(theme);
  const positive = rgb(signed ? lobes.positive : densityColor(theme));
  const negative = rgb(signed ? lobes.negative : densityColor(theme));
  const out = new Uint8ClampedArray(values.length * 4);
  values.forEach((v, i) => {
    if (v === 0 || max === 0) return;
    out.set([...(v > 0 ? positive : negative), Math.round((255 * Math.abs(v)) / max)], 4 * i);
  });
  return out;
}

export function pointPosition(grid: Grid, at: [number, number, number]): [number, number, number] {
  return [0, 1, 2].map((d) => grid.origin[d]! + at[0] * grid.axes[0][d]! + at[1] * grid.axes[1][d]! + at[2] * grid.axes[2][d]!) as
    [number, number, number];
}

/** One line per point of the plane, numbers in full. */
export function sliceCsv(field: Float64Array, grid: Grid, axis: Axis, index: number, units: string): string {
  const { width, height, values } = sliceValues(field, grid.shape, axis, index);
  const lines = [`x (bohr),y (bohr),z (bohr),value (${units})`];
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      lines.push([...pointPosition(grid, sliceIndex(axis, index, row, column)), values[row * width + column]].join(","));
    }
  }
  return lines.map((line) => `${line}\r\n`).join("");
}

const within = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

/** URL values brought into range; a missing slice is the middle one, a missing orbital the first. */
export function clampView(q: { slice?: number; orbital?: number }, shape: Shape, axis: Axis, nOrbitals: number): { slice: number; orbital: number } {
  const last = shape[axis] - 1;
  return {
    slice: within(q.slice ?? Math.floor(last / 2), 0, last),
    orbital: within(q.orbital ?? 1, 1, Math.max(nOrbitals, 1)),
  };
}
