import { expect, it } from "vitest";
import { measure, pickAtom, separation } from "./measure.ts";

const positions = [1, 0, 0, 9, 0, 0, 1, 2, 0];

it("measures across the periodic boundary", () => {
  expect(separation(positions, 0, 1, [10, 10, 10])).toEqual([-2, 0, 0]);
  expect(measure(positions, [0, 1], [10, 10, 10])).toEqual({ kind: "distance", value: 2 });
  expect(measure(positions, [0, 1], null)).toEqual({ kind: "distance", value: 8 });
});

it("measures the angle at the middle atom", () => {
  expect(measure(positions, [1, 0, 2], null)).toEqual({ kind: "angle", value: 90 });
  expect(measure(positions, [0], null)).toBeNull();
});

it("picks the nearest sphere on the ray", () => {
  const two = [0, 0, -5, 0, 0, -2];
  expect(pickAtom([0, 0, 0], [0, 0, -1], two, [1, 0.5])).toBe(1);
  expect(pickAtom([0, 0, 0], [0, 0, 1], two, [1, 0.5])).toBe(-1);
  expect(pickAtom([3, 0, 0], [0, 0, -1], two, [1, 0.5])).toBe(-1);
});
