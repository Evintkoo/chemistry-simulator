import * as fc from "fast-check";
import { expect, it } from "vitest";
import { frozen } from "../../../app/testModules.ts";
import { distance, frameCsv, frameLabel, nextFrame, unwrap } from "./trajectory.ts";

const cell = frozen({ x: 10, y: 20, z: 40 });

it("unwraps with the image counters", () => {
  const out = unwrap(Float64Array.from([1, 2, 3, 9, 19, 39]), Int32Array.from([1, -1, 2, -2, 1, -1]), cell);
  expect(Array.from(out)).toEqual([11, -18, 83, -11, 39, -1]);
});

it("measures plainly and across the periodic boundary", () => {
  const a = frozen({ x: 0.5, y: 0, z: 0 });
  const b = frozen({ x: 9.5, y: 0, z: 0 });
  expect(distance(a, b, cell, "euclidean")).toBe(9);
  expect(distance(a, b, cell, "minimum_image")).toBe(1);
});

it("wrapping an unwrapped position returns it", () => {
  const coordinate = fc.double({ min: 0, max: 9.999, noNaN: true });
  fc.assert(fc.property(coordinate, fc.integer({ min: -5, max: 5 }), (x, image) => {
    const wide = unwrap(Float64Array.from([x, 0, 0]), Int32Array.from([image, 0, 0]), cell)[0]!;
    expect(Math.abs(wide - image * cell.x - x)).toBeLessThan(1e-12);
  }));
});

it("labels time for MD only", () => {
  expect(frameLabel("nve", 2500, 0.002).time).toBe("5 tau");
  expect(frameLabel("nve", 2500, 0.002).step).toBe("Step 2500");
  expect(frameLabel("mc_nvt", 2560, null)).toEqual({ step: "Move 2560", time: null });
});

it.each([
  ["next frame is loaded", { index: 0, playing: true, hidden: false }, 1],
  ["next frame is not loaded", { index: 1, playing: true, hidden: false }, null],
  ["last frame", { index: 3, playing: true, hidden: false }, null],
  ["paused", { index: 0, playing: false, hidden: false }, null],
  ["hidden", { index: 0, playing: true, hidden: true }, null],
])("playback: %s", (_, state, next) => {
  expect(nextFrame({ ...state, count: 4, loaded: new Set([0, 1, 3]) })).toBe(next);
});

it("writes a frame as CSV", () => {
  expect(frameCsv(Uint32Array.from([1, 7]), Float64Array.from([0.5, 1, 2, 3, 4, 0.1 + 0.2])))
    .toBe("id,x,y,z\r\n1,0.5,1,2\r\n7,3,4,0.30000000000000004\r\n");
});
