import { expect, it } from "vitest";
import { buildLattice } from "./lattice.ts";
import { validateStructure } from "./validate.ts";

function built(kind: "sc" | "bcc" | "fcc", cells: [number, number, number], density: number) {
  const got = buildLattice({ kind, cells, density });
  if (!got.ok) throw new Error(got.error.message);
  return got.value;
}

it("FCC 4x4x4 at 0.8442 has 256 atoms", () => {
  const s = built("fcc", [4, 4, 4], 0.8442);
  expect(s.atoms.ids).toHaveLength(256);
  expect(s.atoms.ids[255]).toBe(256);
  for (const edge of s.cell) expect(edge).toBeCloseTo(Math.cbrt(256 / 0.8442), 12);
  expect(validateStructure(s)).toEqual([]);
});

it("orders ix, iy, iz with the basis innermost", () => {
  const s = built("bcc", [1, 1, 2], 2);
  expect(s.atoms.positions).toEqual([[0, 0, 0], [0.5, 0.5, 0.5], [0, 0, 1], [0.5, 0.5, 1.5]]);
  expect(built("sc", [3, 3, 3], 1).atoms.ids).toHaveLength(27);
});

it("refuses bad replicas, density and size", () => {
  expect(buildLattice({ kind: "sc", cells: [0, 1, 1], density: 1 }).ok).toBe(false);
  expect(buildLattice({ kind: "sc", cells: [1, 1, 1], density: 0 }).ok).toBe(false);
  expect(buildLattice({ kind: "sc", cells: [32, 32, 32], density: 1 }).ok).toBe(true);
  expect(buildLattice({ kind: "fcc", cells: [21, 20, 20], density: 1 })).toMatchObject({ ok: false, error: { code: "scientific_validation" } });
});

it("refuses a density too small for a finite cell", () => {
  expect(buildLattice({ kind: "fcc", cells: [1, 1, 1], density: Number.MIN_VALUE })).toMatchObject({
    ok: false, error: { issues: [{ path: "/density", code: "invalid_density" }] },
  });
});
