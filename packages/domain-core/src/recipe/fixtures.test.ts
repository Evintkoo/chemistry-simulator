import { expect, it } from "vitest";
import { BASIS, box, h2, lattice, md, mc, relax, scf } from "./fixtures.ts";

it("builds an fcc lattice of 4 atoms per cell", () => {
  const got = lattice(2, 0.5);
  expect(got.atoms.ids).toHaveLength(32);
  expect(got.cell[0] ** 3).toBeCloseTo(32 / 0.5, 10);
});

it("puts the atoms of a box 2 apart", () => {
  expect(box(3).atoms.positions).toEqual([[0, 0, 0], [2, 0, 0], [4, 0, 0]]);
  expect(box().atoms.ids).toEqual([1, 2]);
});

it("makes a neutral H2 at the asked distance", () => {
  const got = h2(1.6);
  expect(got.atoms.map((a) => [a.z, a.xyz_bohr[2]])).toEqual([[1, 0], [1, 1.6]]);
  expect([got.charge, got.multiplicity]).toEqual([0, 1]);
  expect(BASIS.shells.map((s) => s.z)).toContain(1);
});

it("lets a change replace one parameter of a request", () => {
  for (const [request, action] of [[md, "md"], [mc, "mc"], [relax, "relax"], [scf, "scf"]] as const) {
    expect(request().action).toBe(action);
    expect(request({ extra: 7 }).parameters).toMatchObject({ extra: 7 });
  }
});

it("does not build a lattice that cannot be", () => {
  expect(() => lattice(0, 0.5)).toThrow(Error);
});
