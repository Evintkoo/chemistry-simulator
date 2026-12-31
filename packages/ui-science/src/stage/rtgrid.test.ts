import { expect, it } from "vitest";
import { buildGrid } from "./rtgrid.ts";

it("lists every sphere in every cell it reaches into", () => {
  const positions = Float32Array.of(0, 0, 0, 5, 0, 0, 5.5, 0.2, 0);
  const radius = Float32Array.of(0.5, 0.5, 0.5);
  const g = buildGrid(positions, radius);
  const at = (x: number, y: number, z: number) => {
    const [ix, iy, iz] = [x, y, z].map((v, d) => Math.floor((v - g.origin[d]!) / g.cell)) as [number, number, number];
    const c = (iz * g.dims[1] + iy) * g.dims[0] + ix;
    const start = g.cells[4 * c]!;
    return Array.from({ length: g.cells[4 * c + 1]! }, (_, k) => g.items[4 * (start + k)]);
  };
  expect(at(0, 0, 0)).toContain(0);
  expect(at(5.2, 0.1, 0)).toEqual(expect.arrayContaining([1, 2]));
  expect(at(0.1, 0, 0)).not.toContain(1);
  expect(buildGrid(new Float32Array(0), new Float32Array(0)).dims).toEqual([1, 1, 1]);
});
