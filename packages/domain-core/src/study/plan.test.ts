import type { CanonicalStructure, MaterialsStructure, QuantumStructure, RecipeInput, StudyRequest } from "@bstudio/contracts";
import { expect, it } from "vitest";
import { h2, lattice, MATERIALS, mc, md, QUANTUM, relax, scf } from "../recipe/fixtures.ts";
import { validateRecipe } from "../recipe/validate.ts";
import type { EditionCaps } from "../recipe/validate.ts";
import { planStudy } from "./plan.ts";

const solid = lattice(4, 0.8442);
const PARENT = "d".repeat(64);
const ids = { projectId: "p", recipeId: "r" };

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

function base(s: CanonicalStructure, input: RecipeInput, caps: EditionCaps = MATERIALS) {
  const got = validateRecipe(s, input, caps, []);
  if (!got.ok) throw new Error(got.error.message);
  return freeze(got.value);
}

function points(s: CanonicalStructure, input: RecipeInput, req: StudyRequest, caps: EditionCaps = MATERIALS) {
  const got = planStudy(base(s, input, caps), freeze(s), freeze(req), PARENT);
  if (!got.ok) throw new Error(got.error.message);
  return got.value;
}

const sweep = (temperatures: number[], densities: number[], seeds: number[]): StudyRequest =>
  ({ ...ids, kind: "sweep", temperatures, densities, seeds });
const config = (p: { recipe: { config: unknown } }) => p.recipe.config as {
  seed: number; initial_temperature: number; sampler: { temperature?: number }; structure: MaterialsStructure;
};

it("sweeps temperatures, densities and seeds in that order", () => {
  const got = points(solid, md(), sweep([1, 2], [0.7, 0.8], [5, 6]));
  expect(got.map((p) => [p.label.temperature, p.label.density, p.label.seed])).toEqual([
    [1, 0.7, 5], [1, 0.7, 6], [1, 0.8, 5], [1, 0.8, 6], [2, 0.7, 5], [2, 0.7, 6], [2, 0.8, 5], [2, 0.8, 6],
  ]);
  for (const p of got) {
    const s = p.structure as MaterialsStructure;
    expect(Math.abs(s.atoms.ids.length / (s.cell[0] * s.cell[1] * s.cell[2]) - p.label.density)).toBeLessThan(1e-12);
    s.atoms.positions.forEach((position, i) => position.forEach((x, a) =>
      expect(x / s.cell[a]).toBeCloseTo(solid.atoms.positions[i][a] / solid.cell[a], 12)));
    expect(config(p)).toMatchObject({ seed: p.label.seed, initial_temperature: p.label.temperature, structure: s });
  }
  expect((got[0].structure as MaterialsStructure).provenance.parent_sha256).toBe(PARENT);
});

it("mc sweeps set both temperatures", () => {
  const got = points(solid, mc(), sweep([1.5], [0.8], [1]));
  expect(config(got[0]).initial_temperature).toBe(1.5);
  expect(config(got[0]).sampler.temperature).toBe(1.5);
});

it("a bond scan puts the two atoms on z", () => {
  const got = points(h2(), scf(), { ...ids, kind: "bond_scan", distancesBohr: [1.4, 2.0] }, QUANTUM);
  expect(got.map((p) => (p.structure as QuantumStructure).atoms.map((a) => a.xyz_bohr))).toEqual([
    [[0, 0, 0], [0, 0, 1.4]], [[0, 0, 0], [0, 0, 2.0]],
  ]);
  expect(got.map((p) => p.label)).toEqual([{ distanceBohr: 1.4 }, { distanceBohr: 2.0 }]);
});

it("a vacancy study relaxes with and without the atom", () => {
  const [pristine, holed] = points(solid, relax(), { ...ids, kind: "vacancy", atomId: 7 });
  expect(pristine.structure).toEqual(solid);
  const s = holed.structure as MaterialsStructure;
  expect(s.atoms.ids).toHaveLength(255);
  expect(s.atoms.ids).not.toContain(7);
  expect(s.provenance).toEqual({ kind: "vacancy", params: { removed_id: 7 }, parent_sha256: PARENT });
  expect([pristine.label, holed.label]).toEqual([{ vacancy: 0 }, { vacancy: 1 }]);
});

it("takes 1 to 64 distinct points", () => {
  const seeds = Array.from({ length: 65 }, (_, i) => i);
  const plan = (req: StudyRequest) => planStudy(base(solid, md()), solid, req);
  expect(plan(sweep([1], [0.8], seeds.slice(0, 64))).ok).toBe(true);
  for (const req of [sweep([1], [0.8], []), sweep([1], [0.8], seeds), sweep([1], [0.8], [3, 3])]) {
    expect(plan(req)).toMatchObject({ ok: false, error: { code: "validation" } });
  }
}, 60_000); // 65 recipes of 256 atoms are validated several times over

it("refuses a point that breaks a submit rule and a study of the wrong edition", () => {
  // At density 8 the box side is about 3.2, below twice the cutoff plus skin.
  expect(planStudy(base(solid, md()), solid, sweep([1], [8], [1]))).toMatchObject({
    ok: false, error: { code: "scientific_validation", issues: [{ path: "/points/0/model/cutoff" }] },
  });
  expect(planStudy(base(solid, md()), solid, { ...ids, kind: "vacancy", atomId: 1 })).toMatchObject({
    ok: false, error: { code: "validation" },
  });
  expect(planStudy(base(h2(), scf(), QUANTUM), h2(), sweep([1], [1], [1]))).toMatchObject({
    ok: false, error: { code: "validation" },
  });
});

it.each<[string, () => ReturnType<typeof planStudy>, string]>([
  ["a density of zero", () => planStudy(base(solid, md()), solid, sweep([1], [0], [1])), "/densities"],
  ["a bond scan of a solid", () => planStudy(base(solid, md()), solid, { ...ids, kind: "bond_scan", distancesBohr: [1] }), "/kind"],
  ["a distance of zero", () => planStudy(base(h2(), scf(), QUANTUM), h2(), { ...ids, kind: "bond_scan", distancesBohr: [0] }), "/distancesBohr"],
  ["an atom that is not there", () => planStudy(base(solid, relax()), solid, { ...ids, kind: "vacancy", atomId: 999 }), "/atomId"],
])("refuses %s", (_, plan, path) => {
  expect(plan()).toMatchObject({ ok: false, error: { code: "validation", issues: [{ path, code: "invalid_study" }] } });
});

it("refuses a recipe that cannot be written as JSON instead of comparing it", () => {
  const spoiled = structuredClone(base(h2(), scf(), QUANTUM));
  const basis = (spoiled.config as unknown as { basis: { shells: { exponents: number[] }[] } }).basis;
  basis.shells[0].exponents[0] = Number.NaN;
  const got = planStudy(spoiled, h2(), { ...ids, kind: "bond_scan", distancesBohr: [1.4] });
  expect(got).toMatchObject({ ok: false, error: { code: "validation" } });
});

it("does not turn a programming error into a refusal", () => {
  const request = { ...ids, kind: "sweep", temperatures: null } as unknown as StudyRequest;
  expect(() => planStudy(base(solid, md()), solid, request)).toThrow(TypeError);
});

it("refuses a study of a structure whose text has no canonical form", () => {
  // A vacancy study keeps the pristine structure as given, lone surrogate and all.
  const named = { ...solid, provenance: { ...solid.provenance, kind: "\ud800" } } as CanonicalStructure;
  const got = planStudy(base(solid, relax()), named, { ...ids, kind: "vacancy", atomId: 1 }, PARENT);
  expect(got).toMatchObject({ ok: false, error: { code: "validation", message: "string holds a lone surrogate" } });
});
