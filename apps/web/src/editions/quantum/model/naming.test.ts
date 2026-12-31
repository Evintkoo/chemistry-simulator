import { expect, it } from "vitest";
import { moleculeOf } from "./molecules.ts";
import { newName, runLine } from "./naming.ts";

it("renames only a simulation that still has a name the app gave it", () => {
  for (const given of ["Water", "Water 3", "Molecule", "Molecule 2", "Hydrogen molecule", "Methane"]) {
    expect(newName(given, moleculeOf("ammonia"))).toBe("Ammonia");
  }
  for (const typed of ["My water", "Water test", "water", "Run 4"]) expect(newName(typed, moleculeOf("ammonia"))).toBeNull();
});

it("keeps the name when it already says the molecule, or the molecule has none", () => {
  expect(newName("Water 2", moleculeOf("water"))).toBeNull();
  expect(newName("Water", { ...moleculeOf("water"), charge: 2 })).toBeNull();
});

it("says which molecule a run calculated and in how much detail", () => {
  expect(runLine({ structure: moleculeOf("ammonia"), basis: { name: "sto-3g" } })).toBe("Ammonia · Quick (STO-3G)");
  expect(runLine({ structure: { ...moleculeOf("water"), charge: 2 } })).toBe("Your own molecule");
  expect(runLine({})).toBeNull();
});
