import { expect, it } from "vitest";
import type { ResultManifest } from "@bstudio/contracts";
import { frozen } from "../../../app/testModules.ts";
import { energyView, logPoints, scfRowsFromSeries, scfRowsFromTrace, traceTable } from "./scfView.ts";

const columns = ["iter", "e_total", "delta_e", "delta_p", "residual", "diis_size"];

it("has no energy change at iteration 1 from either source", () => {
  const series = frozen([{ seq: 1, step: 1, values: { e_total: -1.4, delta_p: 0.5, residual: 0.1, diis_size: 0 } }]);
  expect(scfRowsFromSeries(series)).toEqual([{ iter: 1, eTotal: -1.4, deltaE: null, deltaP: 0.5, residual: 0.1, diis: 0 }]);
  expect(scfRowsFromTrace(columns, new Float64Array([1, -1.4, NaN, 0.5, 0.1, 0]))[0]!.deltaE).toBeNull();
});

it("maps names, not positions, and keeps a gap", () => {
  const sample = { seq: 2, step: 2, values: { e_total: -1.5, delta_e: 0.2, delta_p: 0.03, residual: 0.004, diis_size: 5 } };
  const row = { iter: 2, eTotal: -1.5, deltaE: 0.2, deltaP: 0.03, residual: 0.004, diis: 5 };
  expect(scfRowsFromSeries(frozen([sample, { seq: 3, gap: true as const }]))).toEqual([row, { gap: true }]);
  const shuffled = ["residual", "diis_size", "iter", "delta_p", "e_total", "delta_e"];
  expect(scfRowsFromTrace(shuffled, new Float64Array([0.004, 5, 2, 0.03, -1.5, 0.2]))).toEqual([row]);
});

it("writes the units of the trace columns", () => {
  const table = traceTable(scfRowsFromTrace(columns, new Float64Array([1, -1, NaN, 0.5, 0.1, 0])));
  expect([table.x, ...table.y].map((c) => c.unit)).toEqual(["1", "hartree", "hartree", "1", "1", "1"]);
  expect(table.y[1]!.values).toEqual([null]);
});

it("takes log10 and counts what it cannot", () => {
  expect(logPoints(frozen([1e-2, 1, null, 0, -1]))).toEqual({ values: [-2, 0, null, null, null], dropped: 2 });
});

const s = (value: number, units = "1") => ({ value, units });

it("gives energies with their unit and marks a failed check", () => {
  const summary = frozen({
    e_total: s(-1.1, "hartree"), e_electronic: s(-1.8, "hartree"), e_nuclear: s(0.7, "hartree"),
    trace_error: s(1e-3), idempotency_error: s(1e-8), commutator_residual: s(0), orthogonality_error: s(1e-12),
  }) as unknown as ResultManifest["summary"];
  const view = energyView(summary);
  expect(view.energies).toEqual([
    { id: "e_elec", value: -1.8, unit: "hartree" }, { id: "e_nuclear", value: 0.7, unit: "hartree" },
    { id: "e_total", value: -1.1, unit: "hartree" },
  ]);
  expect(view.checks.filter((c) => !c.ok).map((c) => c.id)).toEqual(["trace_error"]);
});

it("shows no energy without a total energy", () => {
  expect(energyView({ e_nuclear: s(0.7, "hartree") } as unknown as ResultManifest["summary"]).energies).toEqual([]);
});

it("reads no rows from a trace without columns, and skips checks a run did not write", () => {
  expect(scfRowsFromTrace([], new Float64Array(0))).toEqual([]);
  expect(energyView({ e_total: s(-1, "hartree") }).checks).toEqual([]);
});
