import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "three";
import { Cloud, worldToField } from "./cloud.ts";

it("puts grid points at the middles of the texels, k along x of the texture", () => {
  const grid = { origin: [-1, -2, -3] as [number, number, number], axes: [[0.5, 0, 0], [0, 1, 0], [0, 0, 2]] as [[number, number, number], [number, number, number], [number, number, number]], shape: [4, 3, 2] as [number, number, number] };
  const m = worldToField(grid);
  const at = (i: number, j: number, k: number) => new Vector3(-1 + 0.5 * i, -2 + j, -3 + 2 * k).applyMatrix4(m).toArray();
  expect(at(0, 0, 0)).toEqual([0.25, 1 / 6, 0.125].map((v) => expect.closeTo(v, 6)));
  expect(at(3, 2, 1)).toEqual([0.75, 5 / 6, 0.875].map((v) => expect.closeTo(v, 6)));
});

it("morphs between two fields of one grid, unless the reader is calm, and frees both", () => {
  const uniforms = Object.fromEntries(["uMix", "uFieldA", "uFieldB", "uSigned", "uLevel", "uTexel", "uCell"].map((n) => [n, { value: null as unknown }]));
  uniforms["uWorldToField"] = { value: new Matrix4() };
  uniforms["uTexel"] = { value: new Vector3() };
  const cloud = new Cloud(uniforms as never);
  const grid = { origin: [0, 0, 0] as [number, number, number], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as [[number, number, number], [number, number, number], [number, number, number]], shape: [2, 2, 2] as [number, number, number] };
  const field = (v: number) => ({ grid, values: new Float64Array(8).fill(v), signed: false, iso: null });
  cloud.set(field(1), 0, false);
  cloud.set(field(2), 100, false);
  expect(cloud.advance(110)).toBe(true);
  cloud.set(field(3), 120, false);
  cloud.set(field(4), 130, true);
  expect(cloud.advance(130)).toBe(false);
  cloud.set(field(5), 140, false);
  cloud.dispose();
  expect(cloud.shown).toBe(false);
});
