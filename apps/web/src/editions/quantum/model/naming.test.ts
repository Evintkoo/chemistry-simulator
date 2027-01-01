import { expect, it } from "vitest";
import { moleculeOf, withBond } from "./molecules.ts";
import { newName, runLine, untouched } from "./naming.ts";

const water = moleculeOf("water");

it("renames only a simulation that still has a name the app gave it", () => {
  for (const given of ["Water", "Water 3", "Molecule", "Molecule 2", "Methane"]) {
    expect(newName(given, water, moleculeOf("ammonia"))).toBe("Ammonia");
  }
  for (const typed of ["My water", "Water test", "water", "Run 4"]) expect(newName(typed, water, moleculeOf("ammonia"))).toBeNull();
});

it("keeps the name while the molecule is the same, whatever its bond length", () => {
  expect(newName("Hydrogen molecule", moleculeOf("h2"), withBond(moleculeOf("h2"), 1.2))).toBeNull();
  expect(newName("Water 2", water, moleculeOf("water"))).toBeNull();
  expect(newName("Water", water, { ...moleculeOf("water"), charge: 2 })).toBeNull();
});

it("leaves alone a simulation that somebody has renamed or archived", () => {
  expect(untouched(1, null)).toBe(true);
  // The app's own earlier rename left this version.
  expect(untouched(2, 2)).toBe(true);
  expect(untouched(2, null)).toBe(false);
  expect(untouched(3, 2)).toBe(false);
});

it("says which molecule a run calculated and in how much detail", () => {
  expect(runLine({ structure: moleculeOf("ammonia"), basis: { name: "sto-3g" } })).toBe("Ammonia · Quick (STO-3G)");
  expect(runLine({ structure: { ...moleculeOf("water"), charge: 2 } })).toBe("Your own molecule");
  expect(runLine({})).toBeNull();
});

it("keeps a name that already says the molecule, and an unknown basis as it is written", () => {
  expect(newName("Water 2", moleculeOf("h2"), water)).toBeNull();
  expect(runLine({ structure: water, basis: { name: "cc-pvdz" } })).toMatch(/cc-pvdz$/);
  expect(runLine({ structure: water })).not.toContain("·");
});
