import { expect, it } from "vitest";
import { checkComparable } from "./compare.ts";
import type { ComparableRun } from "./compare.ts";

const materials = {
  edition: "materials", units: "lj_reduced", seed: 1, initial_temperature: 1,
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  sampler: { kind: "nve", dt: 0.002, steps: 100 },
};
const quantum = { edition: "quantum", units: "atomic", seed: 1, method: "rhf", basis: { sha256: "a" } };
const run = (config: Record<string, unknown>): ComparableRun => ({ config: config as never, validity: "accepted" });
const changed = (change: Record<string, unknown>) => [run(materials), run({ ...materials, ...change })];

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

it("compares 2 to 16 runs", () => {
  const many = (n: number) => Array.from({ length: n }, () => run(materials));
  for (const n of [1, 17]) expect(checkComparable(many(n), false)).toMatchObject({ ok: false, error: { code: "validation" } });
  for (const n of [2, 16]) expect(checkComparable(freeze(many(n)), false)).toEqual({ ok: true, value: [] });
});

it("refuses runs that are not accepted or differ in edition or units, even when allowed", () => {
  for (const items of [
    [run(materials), { ...run(materials), validity: "partial" as const }],
    [run(materials), run(quantum)],
    changed({ units: "atomic" }),
  ]) {
    expect(checkComparable(items, true)).toMatchObject({ ok: false, error: { code: "scientific_validation" } });
  }
});

it.each([
  ["/model/sigma", changed({ model: { ...materials.model, sigma: 1.1 } })],
  ["/model/cutoff_mode", changed({ model: { ...materials.model, cutoff_mode: "truncate" } })],
  ["/basis/sha256", [run(quantum), run({ ...quantum, basis: { sha256: "b" } })]],
  ["/method", [run(quantum), run({ ...quantum, method: "uhf" })]],
])("refuses a difference in %s unless allowed, then lists it", (path, items) => {
  expect(checkComparable(items, false)).toMatchObject({ ok: false, error: { code: "scientific_validation" } });
  expect(checkComparable(items, true)).toMatchObject({ ok: true, value: [{ path }] });
});

it("always lists seeds, temperatures and sampler differences", () => {
  const items = changed({ seed: 2, initial_temperature: 2, sampler: { kind: "nve", dt: 0.001, steps: 100 } });
  expect(checkComparable(freeze(items), false)).toEqual({ ok: true, value: [
    { path: "/seed", values: [1, 2] },
    { path: "/initial_temperature", values: [1, 2] },
    { path: "/sampler/dt", values: [0.002, 0.001] },
  ] });
});

it("shows null for a field one run does not have, and compares numbers JSON cannot hold", () => {
  const without = run({ ...materials, initial_temperature: undefined });
  expect(checkComparable([run(materials), without], false)).toEqual({ ok: true, value: [
    { path: "/initial_temperature", values: [1, null] },
  ] });
  const infinite = (t: number) => run({ ...materials, initial_temperature: t });
  expect(checkComparable([infinite(Infinity), infinite(Infinity)], false)).toEqual({ ok: true, value: [] });
  expect(checkComparable([infinite(Infinity), infinite(-Infinity)], false)).toMatchObject({
    ok: true, value: [{ path: "/initial_temperature" }],
  });
});
