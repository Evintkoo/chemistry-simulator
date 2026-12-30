// SCF iterations and energies as the views show them. Nothing here is computed by the browser except log10.
import type { Column, ResultManifest, SeriesTable } from "@bstudio/contracts";
import type { MetricsSample } from "@bstudio/web-client";

/** Iteration 1 has no energy change: NaN in the stored trace, no key in the live events. */
export type ScfRow = { iter: number; eTotal: number; deltaE: number | null; deltaP: number; residual: number; diis: number };

const known = (v: number | undefined): number | null => (v === undefined || Number.isNaN(v) ? null : v);

export function scfRowsFromSeries(s: readonly MetricsSample[]): (ScfRow | { gap: true })[] {
  return s.map((sample) => {
    if ("gap" in sample) return { gap: true };
    const v = sample.values;
    return {
      iter: sample.step, eTotal: v.e_total!, deltaE: known(v.delta_e), deltaP: v.delta_p!, residual: v.residual!,
      diis: v.diis_size!,
    };
  });
}

export function scfRowsFromTrace(columns: readonly string[], rows: Float64Array): ScfRow[] {
  const width = columns.length;
  return Array.from({ length: width === 0 ? 0 : rows.length / width }, (_, i) => {
    const at = (name: string) => rows[i * width + columns.indexOf(name)]!;
    return {
      iter: at("iter"), eTotal: at("e_total"), deltaE: known(at("delta_e")), deltaP: at("delta_p"),
      residual: at("residual"), diis: at("diis_size"),
    };
  });
}

export function traceTable(rows: readonly ScfRow[]): SeriesTable {
  const column = (id: string, unit: string, pick: (r: ScfRow) => number | null): Column =>
    ({ id, label: id, unit, values: rows.map(pick) });
  return {
    x: column("iter", "1", (r) => r.iter),
    y: [
      column("e_total", "hartree", (r) => r.eTotal),
      column("delta_e", "hartree", (r) => r.deltaE),
      column("delta_p", "1", (r) => r.deltaP),
      column("residual", "1", (r) => r.residual),
      column("diis_size", "1", (r) => r.diis),
    ],
  };
}

/** log10 of each value; a value that is missing or not positive is a gap, and the latter are counted. */
export function logPoints(values: readonly (number | null)[]): { values: (number | null)[]; dropped: number } {
  return {
    values: values.map((v) => (v !== null && v > 0 ? Math.log10(v) : null)),
    dropped: values.filter((v) => v !== null && !(v > 0)).length,
  };
}

export type EnergyId = "e_elec" | "e_nuclear" | "e_total";
export type CheckId = "trace_error" | "idempotency_error" | "commutator_residual" | "orthogonality_error";

const ENERGIES: readonly [EnergyId, string][] = [["e_elec", "e_electronic"], ["e_nuclear", "e_nuclear"], ["e_total", "e_total"]];
const CHECKS: readonly CheckId[] = ["trace_error", "idempotency_error", "commutator_residual", "orthogonality_error"];
export const CHECK_LIMIT = 1e-8;

type Scalar = { value: number; units: string };
export const scalar = (summary: ResultManifest["summary"], name: string): Scalar | undefined =>
  (summary as unknown as Record<string, Scalar | undefined>)[name];

export function energyView(summary: ResultManifest["summary"]): {
  energies: { id: EnergyId; value: number; unit: string }[];
  checks: { id: CheckId; value: number; ok: boolean }[];
} {
  // A nonconverged run writes no total energy; its other numbers are not energies of a solution.
  const converged = scalar(summary, "e_total") !== undefined;
  return {
    energies: converged
      ? ENERGIES.flatMap(([id, name]) => {
        const s = scalar(summary, name);
        return s ? [{ id, value: s.value, unit: s.units }] : [];
      })
      : [],
    checks: CHECKS.flatMap((id) => {
      const s = scalar(summary, id);
      return s ? [{ id, value: s.value, ok: s.value <= CHECK_LIMIT }] : [];
    }),
  };
}
