import { expect, it } from "vitest";
import { isosurface } from "../fields/marchingTetrahedra.ts";
import { cube, gaussian, sample } from "../fields/testdata/grid.ts";
import { gradientNormals } from "./surfaces.ts";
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
