import { densityColor } from "@bstudio/design-tokens";
import { expect, it } from "vitest";
import { clampView, sliceColors, sliceCsv, sliceValues, type Axis, type Shape } from "./slices.ts";

const shape: Shape = [2, 3, 4];
const ramp = Float64Array.from({ length: 24 }, (_, i) => i);
const grid = { origin: [0, 0, 0] as Shape, axes: [[1, 0, 0], [0, 2, 0], [0, 0, 3]] as [Shape, Shape, Shape], shape };

it.each([
  [0, 1, 4, 3, [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]],
  [1, 2, 4, 2, [8, 9, 10, 11, 20, 21, 22, 23]],
  [2, 3, 3, 2, [3, 7, 11, 15, 19, 23]],
] as const)("takes plane %i of the ramp", (axis, index, width, height, values) => {
  expect(sliceValues(ramp, shape, axis, index)).toEqual({ width, height, values: Float64Array.from(values) });
});

it.each([
  [0, 1, ["1,0,0,12", "1,0,3,13"], 13],
  [1, 2, ["0,4,0,8", "0,4,3,9"], 9],
  [2, 3, ["0,0,9,3", "0,2,9,7"], 7],
] as const)("writes plane %i as CSV", (axis, index, first, lines) => {
  const csv = sliceCsv(ramp, grid, axis as Axis, index, "bohr^-3").split("\r\n");
  expect(csv[0]).toBe("x (bohr),y (bohr),z (bohr),value (bohr^-3)");
  expect(csv.slice(1, 3)).toEqual(first);
  expect(csv.length).toBe(lines === 13 ? 14 : lines === 9 ? 10 : 8);
});

const values = Float64Array.from([2, -2, 0, -1]);

it("colours by sign with opacity by size", () => {
  expect([...sliceColors(values, true, 2, "light")]).toEqual([213, 94, 0, 255, 0, 114, 178, 255, 0, 0, 0, 0, 0, 114, 178, 128]);
  expect([...sliceColors(values, true, 2, "dark")].slice(0, 8)).toEqual([0xf0, 0x8a, 0x3c, 255, 0x56, 0xb4, 0xe9, 255]);
  expect([...sliceColors(values, true, 0, "light")]).toEqual(Array(16).fill(0));
  const rgb = [1, 3, 5].map((at) => parseInt(densityColor("light").slice(at, at + 2), 16));
  expect([...sliceColors(values, false, 2, "light")].slice(0, 8)).toEqual([...rgb, 255, ...rgb, 255]);
});

it("brings URL values into range", () => {
  expect(clampView({ slice: 9999, orbital: 99 }, [31, 31, 31], 2, 2)).toEqual({ slice: 30, orbital: 2 });
  expect(clampView({}, [31, 31, 31], 0, 2)).toEqual({ slice: 15, orbital: 1 });
});
