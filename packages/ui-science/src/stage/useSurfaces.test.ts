import { expect, it } from "vitest";
import { cube } from "../fields/testdata/grid.ts";
import { blend, sameGrid } from "./useSurfaces.ts";

it("blends two fields on the same grid", () => {
  const grid = cube(2);
  const a = { grid, values: [0, 2], signed: false, iso: null };
  expect(sameGrid(a, { ...a, values: [1, 1] })).toBe(true);
  expect(sameGrid(a, { ...a, grid: cube(3) })).toBe(false);
  expect(Array.from(blend([0, 2], [2, 4], 0.5))).toEqual([1, 3]);
});
