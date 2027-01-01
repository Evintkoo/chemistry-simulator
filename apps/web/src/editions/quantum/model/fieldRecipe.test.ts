import { describe, expect, it } from "vitest";
import { frozen } from "../../../app/testModules.ts";
import type { Vec3 } from "./elements.ts";
import { defaultGrid, fieldRecipeInput, gridFromRaw, gridToRaw } from "./fieldRecipe.ts";

const h2: Vec3[] = frozen([[0, 0, -0.7], [0, 0, 0.7]]);
const long: Vec3[] = frozen([[0, 0, 0], [100, 0, 0]]);

describe("defaultGrid", () => {
  it.each([["H2", h2], ["a 100 bohr molecule", long]] as const)("pads %s by 6 bohr within 128 points", (_name, nuclei) => {
    const g = defaultGrid(nuclei, 0.4);
    for (const d of [0, 1, 2] as const) {
      const low = Math.min(...nuclei.map((p) => p[d]));
      const high = Math.max(...nuclei.map((p) => p[d]));
      expect(g.origin[d]).toBeLessThanOrEqual(low - 6);
      expect(g.origin[d] + (g.shape[d] - 1) * g.axes[d][d]).toBeGreaterThanOrEqual(high + 6);
      expect(g.shape[d]).toBeLessThanOrEqual(128);
    }
  });

  it("keeps the asked spacing when the box fits", () => {
    expect(defaultGrid(h2, 0.4).axes).toEqual([[0.4, 0, 0], [0, 0.4, 0], [0, 0, 0.4]]);
  });
});

it("reads the grid form back and names each bad field", () => {
  const g = defaultGrid(h2, 0.4);
  expect(gridFromRaw(gridToRaw(g))).toEqual({ ok: true, value: g });
  const bad = gridFromRaw({ origin: ["", "0", "0"], spacing: "0", points: ["129", "0", "1.5"] });
  expect(bad.ok ? [] : bad.error.map((i) => i.path)).toEqual(["/grid/origin", "/grid/axes", "/grid/shape"]);
});

const scf = frozen({
  schema_version: "1.0", edition: "quantum", action: "scf", units: "atomic", seed: 7,
  structure: { schema: "structure.quantum/1" }, basis: { name: "sto-3g", version: "1", sha256: "x", shells: [] },
  method: "rhf", scf: { guess: "core" }, integrals: { provider: "dense" },
});
const grid = defaultGrid(h2, 0.4);

describe("fieldRecipeInput", () => {
  it("sends index 0 for a density and the basis by name only", () => {
    expect(fieldRecipeInput(scf, "s", "a", { quantity: "density", orbital: 2, grid })).toEqual({
      structureId: "s", action: "field", seed: 7, inputs: [{ name: "scf", attemptId: "a" }],
      parameters: { basis: { name: "sto-3g" }, method: "rhf", scf: { guess: "core" }, integrals: { provider: "dense" },
        quantity: "density", orbital_index: 0, grid },
    });
  });

  it("turns screen orbital 2 into index 1", () => {
    expect(fieldRecipeInput(scf, "s", "a", { quantity: "orbital", orbital: 2, grid }).parameters.orbital_index).toBe(1);
  });
});

it("adds a point where rounding leaves the last one short of the box", () => {
  const grid = defaultGrid([[0, 0, 0], [0.1, 0.2, 0.3]], 0.1);
  grid.shape.forEach((n, d) => expect(grid.origin[d]! + (n - 1) * grid.axes[d]![d]!).toBeGreaterThanOrEqual([6.1, 6.2, 6.3][d]!));
});

it("adds a point when rounding would leave the last one short of the padding", () => {
  // 5.2 bohr above the origin at -8.8 in steps of 0.4 lands one rounding step below the edge.
  const g = defaultGrid([[0, 0, -2.8000000000000003], [0, 0, -0.8]], 0.4);
  expect(g.shape[2]).toBe(37);
  expect(g.origin[2] + (g.shape[2] - 1) * g.axes[2][2]).toBeGreaterThanOrEqual(-0.8 + 6);
});
