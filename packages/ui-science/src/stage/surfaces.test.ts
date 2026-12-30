import { expect, it } from "vitest";
import { isosurface } from "../fields/marchingTetrahedra.ts";
import { cube, gaussian, sample } from "../fields/testdata/grid.ts";
import { gradientNormals, refine, surfaceLevels } from "./surfaces.ts";
import { blend, sameGrid } from "./useSurfaces.ts";

it("shades a sphere with radial normals", () => {
  const grid = cube(32);
  const field = sample(grid, gaussian);
  const result = isosurface(field, grid, Math.exp(-1));
  if (!result.ok) throw new Error(result.error);
  const { positions, normals } = gradientNormals(result.value, field, grid, false);
  let worst = 1;
  for (let i = 0; i < positions.length; i += 3) {
    const r = Math.hypot(positions[i]!, positions[i + 1]!, positions[i + 2]!);
    worst = Math.min(worst, (positions[i]! * normals[i]! + positions[i + 1]! * normals[i + 1]! + positions[i + 2]! * normals[i + 2]!) / r);
  }
  expect(worst).toBeGreaterThan(0.99);
});

it("blends two fields on the same grid", () => {
  const grid = cube(2);
  const a = { grid, values: [0, 2], signed: false, iso: null };
  expect(sameGrid(a, { ...a, values: [1, 1] })).toBe(true);
  expect(sameGrid(a, { ...a, grid: cube(3) })).toBe(false);
  expect(Array.from(blend([0, 2], [2, 4], 0.5))).toEqual([1, 3]);
});

it("refines a grid without moving the given points", () => {
  const grid = cube(17);
  const field = sample(grid, gaussian);
  const fine = refine(field, grid);
  expect(fine.grid.shape).toEqual([33, 33, 33]);
  const coarseAt = (i: number, j: number, k: number) => field[(i * 17 + j) * 17 + k];
  const fineAt = (i: number, j: number, k: number) => fine.values[(i * 33 + j) * 33 + k]!;
  expect(fineAt(10, 6, 16)).toBe(coarseAt(5, 3, 8));
  // Between the points the cubic is closer to the true value than a straight line.
  const h = fine.grid.axes[0][0];
  const truth = gaussian(-2 + 11 * h, -2 + 6 * h, -2 + 16 * h);
  const linear = (coarseAt(5, 3, 8)! + coarseAt(6, 3, 8)!) / 2;
  expect(Math.abs(fineAt(11, 6, 16) - truth)).toBeLessThan(Math.abs(linear - truth));
});

it("names each surface with its unit", () => {
  expect(surfaceLevels(false, null)[0]?.label).toBe("Electron density 0.02 per bohr³");
});
