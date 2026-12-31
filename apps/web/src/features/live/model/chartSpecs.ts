// The charts of each action, the same while a run is on and after it, so that none vanishes at the end.
import type { SeriesTable } from "@bstudio/contracts";
import type { ChartSeries, Scale } from "./charts.ts";

export type ChartSpec = { readonly title: string; readonly unit: string; readonly ids: readonly string[]; readonly scale: Scale };
const chart = (title: string, unit: string, scale: Scale, ...ids: string[]): ChartSpec => ({ title, unit, ids, scale });

// The energies of one run share an axis, so that a level total is seen as level while its parts move.
export const CHARTS: Record<string, readonly ChartSpec[]> = {
  md: [chart("Energy", "ε", "shared", "total", "potential", "kinetic"), chart("Temperature", "ε/kB", "around", "temperature")],
  mc: [chart("Potential energy", "ε", "shared", "potential"), chart("Temperature", "ε/kB", "around", "temperature"),
    chart("Share of moves accepted", "", "zero", "acceptance")],
  relax: [chart("Potential energy", "ε", "shared", "potential"), chart("Largest force", "ε/σ", "log", "max_force")],
  scf: [chart("Total energy", "hartree", "shared", "e_total"), chart("Distance from a settled answer", "", "log", "delta_e", "residual")],
};

const LABELS: Record<string, string> = {
  total: "Total energy", potential: "Potential energy", kinetic: "Kinetic energy", temperature: "Temperature",
  acceptance: "Moves accepted", max_force: "Largest force", e_total: "Total energy", delta_e: "Change from the last", residual: "Residual",
};

/** The stored columns of one chart; a chart none of whose quantities was stored has no series. */
export function storedSeries(table: SeriesTable, spec: ChartSpec): ChartSeries[] {
  return spec.ids.flatMap((id) => {
    const column = table.y.find((c) => c.id === id);
    return column ? [{ id, label: LABELS[id] ?? id, values: column.values }] : [];
  });
}

/** Where a step lies along the stored rows, from 0 to 1: the row at or just before it. */
export function placeOf(steps: ArrayLike<number | null>, step: number): number {
  let row = 0;
  while (row + 1 < steps.length && Number(steps[row + 1]) <= step) row += 1;
  return steps.length < 2 ? 1 : row / (steps.length - 1);
}

/** The step of the row nearest a place from 0 to 1. */
export function stepAt(steps: ArrayLike<number | null>, place: number): number {
  return Number(steps[Math.round(Math.min(1, Math.max(0, place)) * (steps.length - 1))]);
}
