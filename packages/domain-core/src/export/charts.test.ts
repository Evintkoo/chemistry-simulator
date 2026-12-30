import { expect, it } from "vitest";
import { chartIndices, chartPoints, planCharts, resolveLog } from "./charts.ts";
import type { ChartRun } from "./charts.ts";

const array = (name: string, shape: number[]) => ({ name, bytes: 8, shape });
const run = (change: Partial<ChartRun>): ChartRun => ({ validity: "accepted", artifacts: [], summary: {}, ...change });

it("makes one spec per thermo column against the first", () => {
  const specs = planCharts(run({
    artifacts: [array("thermo.bsar", [101, 3])], summary: { thermo_columns: ["step", "potential", "temperature"] },
  }));
  expect(specs.map((s) => [s.file, s.xColumn, s.yColumn])).toEqual([["thermo_potential", 0, 1], ["thermo_temperature", 0, 2]]);
  expect(specs[0]).toMatchObject({
    title: "potential against step (shown 101 of 101 points)", log: false, artifact: "thermo.bsar",
    x: { name: "step", units: "1" }, y: { name: "potential", units: "epsilon" },
  });
});

it("charts the SCF trace against iter and the orbital energies against their index", () => {
  const trace = ["iter", "e_total", "delta_e", "delta_p", "residual", "diis_size"];
  const specs = planCharts(run({
    artifacts: [array("scf_trace.bsar", [9, 6]), array("orbital_energies.bsar", [2])], summary: { trace_columns: trace },
  }));
  expect(specs.map((s) => s.file)).toEqual(["scf_trace_e_total", "scf_trace_delta_e", "scf_trace_delta_p",
    "scf_trace_residual", "scf_trace_diis_size", "orbital_energies_energy"]);
  expect(specs.map((s) => s.log)).toEqual([false, false, false, true, false, false]);
  expect(chartPoints(specs[5], [Float64Array.of(-0.5), Float64Array.of(0.7)])).toEqual([[0, -0.5], [1, 0.7]]);
  expect(resolveLog(specs[3], [[1, 0.1], [2, 0]]).log).toBe(false);
  expect(resolveLog(specs[3], [[1, 0.1], [2, null]]).log).toBe(true);
});

it("charts relax, rdf and msd", () => {
  const specs = planCharts(run({
    artifacts: [array("relax_trace.bsar", [5, 3]), array("rdf.bsar", [100, 3]), array("msd.bsar", [20, 2])],
    summary: { trace_columns: ["step", "energy", "max_force"] },
  }));
  expect(specs.map((s) => s.file)).toEqual(["relax_trace_energy", "relax_trace_max_force", "rdf_g", "msd_msd"]);
});

it("gives the array values as points, with NaN as a gap", () => {
  const [spec] = planCharts(run({ artifacts: [array("rdf.bsar", [3, 2])] }));
  const rows = [Float64Array.of(0.5, 1.5), Float64Array.of(1, Number.NaN), Float64Array.of(1.5, Infinity)];
  expect(chartPoints(spec, rows)).toEqual([[0.5, 1.5], [1, null], [1.5, null]]);
});

it("picks every row up to 5000 and 5000 rows above", () => {
  expect(chartIndices(5000)).toHaveLength(5000);
  expect(chartIndices(5000)[4999]).toBe(4999);
  const picked = chartIndices(5001);
  expect(picked).toHaveLength(5000);
  expect(picked[0]).toBe(0);
  expect(picked[4999]).toBe(5000);
  expect(picked.every((index, k) => k === 0 || index > picked[k - 1])).toBe(true);
});

it("starts every title of a partial run with PARTIAL", () => {
  const change = { artifacts: [array("thermo.bsar", [20000, 3])], summary: { thermo_columns: ["step", "potential", "total"] } };
  const partial = planCharts(run({ ...change, validity: "partial" }));
  expect(partial).toHaveLength(2);
  for (const spec of partial) expect(spec.title).toMatch(/^PARTIAL .*\(shown 5000 of 20000 points\)$/);
  for (const spec of planCharts(run(change))) expect(spec.title).not.toContain("PARTIAL");
});

it("leaves an unknown column without units and keeps two charts of one name apart", () => {
  const specs = planCharts(run({
    artifacts: [array("thermo.bsar", [4, 3])], summary: { thermo_columns: ["step", "my column", "my/column"] },
  }));
  expect(specs.map((s) => [s.file, s.y.units])).toEqual([["thermo_my_column", ""], ["thermo_my_column_2", ""]]);
});
