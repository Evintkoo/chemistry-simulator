import { expect, it } from "vitest";
import { bondAngstrom, electronCount, MOLECULES, moleculeOf, presetOf, withBond } from "./molecules.ts";

it("offers the five molecules with the electrons they have", () => {
  expect(MOLECULES.map((m) => m.name)).toEqual(["Hydrogen (H₂)", "Water", "Ammonia", "Methane", "Hydrogen fluoride"]);
  expect(MOLECULES.map((m) => electronCount(moleculeOf(m.id)))).toEqual([2, 10, 10, 10, 10]);
});

it("places ammonia as specified", () => {
  expect(moleculeOf("ammonia").atoms.map((a) => [a.z, ...a.xyz_bohr])).toEqual(
    [[7, 0, 0, 0], [1, 1.771, 0, -0.72], [1, -0.886, 1.534, -0.72], [1, -0.886, -1.534, -0.72]]);
});

it("knows a preset by its atoms and their distances, wherever it was put", () => {
  for (const m of MOLECULES) expect(presetOf(moleculeOf(m.id))).toBe(m.id);
  const moved = moleculeOf("water");
  moved.atoms.forEach((a) => { a.xyz_bohr[0] += 3; });
  expect(presetOf(moved)).toBe("water");
  const bent = moleculeOf("water");
  bent.atoms[1]!.xyz_bohr[1] += 0.3;
  expect(presetOf(bent)).toBeNull();
  expect(presetOf({ ...moleculeOf("water"), charge: 2 })).toBeNull();
});

it("reads and sets the bond length of two atoms in angstrom", () => {
  expect(bondAngstrom(moleculeOf("h2"))).toBeCloseTo(0.74, 6);
  expect(bondAngstrom(moleculeOf("water"))).toBeNull();
  const longer = withBond(moleculeOf("h2"), 1.2);
  expect(bondAngstrom(longer)).toBeCloseTo(1.2, 9);
  expect(presetOf(longer)).toBe("h2");
});
