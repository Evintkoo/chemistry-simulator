import { expect, test } from "vitest";
import { formatNumber } from "./formatNumber.ts";

test.each([
  [0.1 + 0.2, "0.3"],
  [1234567, "1234570"],
  [1e-9, "1e-9"],
  [-0, "-0"],
  [Number.NaN, "NaN"],
  [-Infinity, "-Infinity"],
])("auto %s", (value, text) => {
  expect(formatNumber(value)).toBe(text);
});

test.each([
  [1234567, "1.23e+6"],
  [0.000123456, "1.23e-4"],
])("scientific %s", (value, text) => {
  expect(formatNumber(value, { precision: 3, format: "scientific" })).toBe(text);
});
