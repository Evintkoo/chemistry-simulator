import { expect, it } from "vitest";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { allDifferences, keyRows, runNames, settingWords, shownValue } from "./names.ts";

it("labels runs by letter and what differs, never by id", () => {
  expect(runNames(2, comparison.differences)).toEqual(["A · time step 0.002", "B · time step 0.004"]);
  expect(runNames(3, [])).toEqual(["A", "B", "C"]);
  expect(runNames(2, [{ path: "/structure", values: [{ atoms: 1 }, { atoms: 2 }] }])).toEqual(["A", "B"]);
});

it("says settings and their values in words", () => {
  expect(settingWords("/initial_temperature")).toBe("Starting temperature");
  expect(settingWords("/sampler/temperature")).toBe("Temperature");
  expect(settingWords("/basis/name")).toBe("Detail");
  expect(settingWords("/scf/energy_tol_hartree")).toBe("Energy tol hartree");
  expect([shownValue(1.4), shownValue("sto-3g"), shownValue({ a: 1 }), shownValue(undefined)]).toEqual(["1.4", "sto-3g", "differs", "not set"]);
});

it("puts one quantity on a row with the difference of two runs", () => {
  const [row] = keyRows(comparison);
  expect(row).toMatchObject({ name: "temperature_mean", values: [1.19, 1.21] });
  expect(row!.difference).toBeCloseTo(0.02, 9);
});

const hash = (c: string) => c.repeat(64);
const box = (side: number, atoms: number, more: object = {}) => ({
  structure: { cell: [side, side, side], atoms: { ids: Array(atoms).fill(1), species: Array(atoms).fill("A"), positions: Array(atoms).fill([side / 2, 0, 0]) } },
  ...more,
});
const molecule = (zs: readonly number[], bond: number, more: object = {}) => ({
  structure: { charge: 0, multiplicity: 1, atoms: zs.map((z, i) => ({ id: i + 1, z, xyz_bohr: [0, 0, (i * bond) / 0.529177210903] })), ...more },
});
const rows = (configs: Parameters<typeof allDifferences>[1]) => allDifferences([], configs).map((d) => [d.path, ...d.values]);

it("names what differs about the atoms of a box", () => {
  expect(rows([box(5, 100), box(10, 100)])).toEqual([["density", "0.8", "0.1"]]);
  expect(rows([box(5, 100), box(5, 150)])).toEqual([["atoms", 100, 150], ["density", "0.8", "1.2"]]);
  const moved = box(5, 100);
  moved.structure.atoms.positions[0] = [1, 1, 1];
  expect(rows([box(5, 100), moved])).toEqual([["start", "Different starting positions", "Different starting positions"]]);
});

it("names what differs about a molecule", () => {
  expect(rows([molecule([1, 1], 0.74), molecule([1, 1], 1.2)])).toEqual([["bond", "0.74 Å", "1.2 Å"]]);
  expect(rows([molecule([1, 1], 0.74), molecule([1, 9], 0.74)])).toEqual([["molecule", "H₂", "HF"]]);
  expect(rows([molecule([8, 1, 1], 1), molecule([7, 1, 1, 1], 1)])).toEqual([["atoms", 3, 4], ["molecule", "H₂O", "NH₃"]]);
  expect(rows([molecule([1, 1], 1), molecule([1, 1], 1, { charge: 2 })])).toEqual([["charge", 0, 2]]);
});

it("compares the settings the server leaves out, and never shows a basis hash", () => {
  const a = { ...box(5, 100), basis: { name: "sto-3g" }, scf: { damping: 0, diis: false }, action: "scf" };
  const b = { ...box(5, 100), basis: { name: "6-31g" }, scf: { diis: false, damping: 0.5 }, action: "scf" };
  const all = allDifferences([{ path: "/basis/sha256", values: [hash("a"), hash("b")] }], [a, b]);
  expect(all).toEqual([{ path: "/basis/name", values: ["STO-3G", "6-31G"] }, { path: "/scf/damping", values: [0, 0.5] }]);
  expect(runNames(2, all)).toEqual(["A · detail STO-3G · damping 0", "B · detail 6-31G · damping 0.5"]);
  expect(rows([a, structuredClone(a)])).toEqual([]);
});

const run = (id: string, over: Record<string, { value: number; units: string }>) => ({ attemptId: id, artifactIds: [], summary: over });
const value = (v: number, units = "1") => ({ value: v, units });

it("leads with potential energy, temperature, pressure and drift, each with its error, and keeps statistics for later", () => {
  const summary = {
    potential_tau_int: value(160), potential_blocks: value(12), potential_mean: value(-5, "epsilon"), potential_stderr: value(0.01, "epsilon"),
    pressure_mean: value(1, "epsilon/sigma^3"), pressure_stderr: value(0.1, "epsilon/sigma^3"), temperature_mean: value(0.4, "epsilon/k_B"),
    nve_max_energy_dev_over_max_e0_k0: value(0.0002),
  };
  const rows = keyRows({ series: [run("a", summary), run("b", summary)] } as never);
  expect(rows.filter((r) => r.key).map((r) => r.name))
    .toEqual(["potential_mean", "temperature_mean", "pressure_mean", "nve_max_energy_dev_over_max_e0_k0"]);
  expect(rows.map((r) => r.name)).not.toContain("potential_stderr");
  expect(rows[0]).toMatchObject({ errors: [0.01, 0.01] });
  expect(rows.map((r) => r.unit)).not.toContain("1");
});

it("marks the mean of a run with fewer than 8 blocks", () => {
  const summary = (blocks: number) => ({ potential_mean: value(-5, "epsilon"), potential_blocks: value(blocks) });
  const [row] = keyRows({ series: [run("a", summary(1)), run("b", summary(20))] } as never);
  expect(row!.settling).toEqual([true, false]);
});

it("names molecules it has no formula for, atom by atom", () => {
  const molecule = (...zs: number[]) => ({ structure: { atoms: zs.map((z, i) => ({ z, xyz_bohr: [i, 0, 0] })) } });
  expect(allDifferences([], [molecule(1, 1, 99), molecule(3)])).toContainEqual({ path: "molecule", values: ["H₂Z99", "Li"] });
});

it("reads a run with no structure, a path with no name and settings that are not groups", () => {
  expect(settingWords("/")).toBe("/");
  expect(allDifferences([], [{}, { structure: { charge: 1 } }])).toEqual([{ path: "start", values: ["Different starting positions", "Different starting positions"] }]);
  expect(allDifferences([], [{ note: "a" }, {}])).toContainEqual({ path: "/note", values: ["a", "not set"] });
  expect(allDifferences([], [{ scf: { mixing: 1 } }, { scf: {} }])).toContainEqual({ path: "/scf/mixing", values: [1, "not set"] });
});

it("leads with its first results when a run has none of the four, and tolerates one without a value", () => {
  const series = (summary: Record<string, { value: number; units?: string } | undefined>) => ({ ...comparison.series[0]!, summary });
  const rows = keyRows({ ...comparison, series: [
    series({ e_total: { value: 1 }, gap: { value: 2 }, e_total_blocks: { value: 3 }, only_first: undefined }),
    series({ e_total: { value: 4 }, gap: { value: 5 } }),
  ] as unknown as typeof comparison.series });
  expect(rows.filter((r) => r.key).map((r) => r.name)).toEqual(["e_total", "gap", "only_first"]);
  expect(rows.find((r) => r.name === "only_first")).toMatchObject({ values: [null, null], unit: "", difference: null });
});
