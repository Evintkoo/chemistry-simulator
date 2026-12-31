import { expect, it } from "vitest";
import { Vector3 } from "three";
import { worldToField } from "./cloud.ts";

it("puts grid points at the middles of the texels, k along x of the texture", () => {
  const grid = { origin: [-1, -2, -3] as [number, number, number], axes: [[0.5, 0, 0], [0, 1, 0], [0, 0, 2]] as [[number, number, number], [number, number, number], [number, number, number]], shape: [4, 3, 2] as [number, number, number] };
  const m = worldToField(grid);
  const at = (i: number, j: number, k: number) => new Vector3(-1 + 0.5 * i, -2 + j, -3 + 2 * k).applyMatrix4(m).toArray();
  expect(at(0, 0, 0)).toEqual([0.25, 1 / 6, 0.125].map((v) => expect.closeTo(v, 6)));
  expect(at(3, 2, 1)).toEqual([0.75, 5 / 6, 0.875].map((v) => expect.closeTo(v, 6)));
});
