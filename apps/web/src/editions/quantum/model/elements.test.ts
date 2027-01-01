import { expect, it } from "vitest";
import { frozen } from "../../../app/testModules.ts";
import { displayBonds, elements, toDisplay, type Vec3 } from "./elements.ts";

const h2 = (d: number) => frozen([
  { id: 1, z: 1, pos: [0, 0, 0] as Vec3 },
  { id: 2, z: 1, pos: [0, 0, d] as Vec3 },
]);

it("draws one bond for H2 at 1.4 bohr and none at 6 bohr", () => {
  expect(displayBonds(h2(1.4))).toEqual([[0, 1]]);
  expect(displayBonds(h2(6))).toEqual([]);
});

it("offers H to Ne", () => {
  expect(elements.map((e) => e.z)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

it("converts for display only, and back", () => {
  expect(toDisplay(1.5, "bohr")).toBe(1.5);
  expect(Math.abs(toDisplay(1, "angstrom") - 0.529177210903)).toBeLessThan(1e-15);
  expect(Math.abs(toDisplay(1.4, "angstrom") / 0.529177210903 - 1.4)).toBeLessThan(1e-15);
});

it("gives an element outside the table no radius, so it bonds only through the other's", () => {
  const pair = (z: number) => [{ id: 1, z, pos: [0, 0, 0] as Vec3 }, { id: 2, z, pos: [0, 0, 0.5] as Vec3 }];
  expect(displayBonds(pair(11))).toEqual([]);
});
