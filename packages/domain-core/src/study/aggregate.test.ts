import { expect, it } from "vitest";
import { replicate, studentT975 } from "./aggregate.ts";

it("matches the closed forms of Student's t for 1 and 2 degrees of freedom", () => {
  expect(Math.abs(studentT975(1) - Math.tan(Math.PI * 0.475))).toBeLessThan(1e-9);
  expect(Math.abs(studentT975(2) - 0.95 * Math.sqrt(2 / (4 * 0.975 * 0.025)))).toBeLessThan(1e-9);
});

it("gives the mean and the 95% interval", () => {
  const three = replicate(Object.freeze([1, 2, 3]) as number[]);
  expect(three.n).toBe(3);
  expect(three.mean).toBe(2);
  expect(Math.abs(three.ci95![0] - (2 - 2.484138))).toBeLessThan(1e-6);
  expect(Math.abs(three.ci95![1] - (2 + 2.484138))).toBeLessThan(1e-6);
  expect(replicate([5])).toEqual({ n: 1, mean: 5, ci95: null });
  expect(replicate([])).toEqual({ n: 0, mean: null, ci95: null });
});

it("has no quantile without a whole number of degrees of freedom", () => {
  for (const df of [0, -1, 1.5]) expect(() => studentT975(df)).toThrow(RangeError);
});

it("matches the table of Student's t for 3 and 4 degrees of freedom", () => {
  expect(studentT975(3)).toBeCloseTo(3.182446, 5);
  expect(studentT975(4)).toBeCloseTo(2.776445, 5);
});
