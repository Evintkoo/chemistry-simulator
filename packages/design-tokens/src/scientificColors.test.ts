import { expect, test } from "vitest";
import { densityColor, orbitalColors, speciesColor } from "./scientificColors.ts";

test("orbital colors per theme", () => {
  expect(orbitalColors("light")).toEqual({ positive: "#D55E00", negative: "#0072B2" });
  expect(orbitalColors("dark")).toEqual({ positive: "#F08A3C", negative: "#56B4E9" });
});

test("species colors cycle and neighbours differ", () => {
  expect(speciesColor(0)).toBe("#0072B2");
  expect(speciesColor(8)).toBe(speciesColor(0));
  for (let i = 0; i < 16; i += 1) expect(speciesColor(i)).not.toBe(speciesColor(i + 1));
});

test("density color per theme", () => {
  expect(densityColor("light")).toBe("#6A4C93");
  expect(densityColor("dark")).toBe("#B79CE0");
});

test("an index that is no number takes the first color", () => {
  expect(speciesColor(Number.NaN)).toBe(speciesColor(0));
});
