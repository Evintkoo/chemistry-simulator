// The curves of a sweep. A held temperature is the x axis as set; a starting temperature is not where the run
// ends up, so then each point stands at the run's measured mean temperature.
import { unitLabel } from "./units.ts";
import type { SweepCell } from "./sweep.ts";

export type SweepColumn = {
  readonly id: string; readonly label: string; readonly unit: string; readonly values: (number | null)[];
  readonly ci95?: (readonly [number, number] | null)[];
};
export type SweepChart = { readonly key: string; readonly x: SweepColumn; readonly y: SweepColumn[] };

const unique = (values: readonly number[]) => [...new Set(values)].sort((a, b) => a - b);

/** `settled`: the mean temperature cells of runs that only start at their temperature, else null. */
export function sweepCharts(cells: readonly SweepCell[], quantity: string, settled: readonly SweepCell[] | null):
  { readonly along: "temperature" | "density"; readonly measured: boolean; readonly charts: SweepChart[] } {
  const temperatures = unique(cells.map((c) => c.temperature));
  const densities = unique(cells.map((c) => c.density));
  // Along temperature, unless the sweep has only one.
  const along = temperatures.length > 1 ? "temperature" : "density";
  const other = along === "temperature" ? "density" : "temperature";
  const [xs, lines, line] = along === "temperature" ? [temperatures, densities, "Density"] : [densities, temperatures, "Temperature"];
  const measured = settled !== null && along === "temperature" && quantity !== "temperature_mean";
  const at = (from: readonly SweepCell[], x: number, v: number) => from.find((c) => c[along] === x && c[other] === v);
  const curve = (v: number, points: readonly number[]): SweepColumn => ({
    id: `${other}-${v}`, label: `${line} ${v}`, unit: unitLabel(quantity),
    values: points.map((x) => at(cells, x, v)?.stat.mean ?? null),
    ci95: points.map((x) => at(cells, x, v)?.stat.ci95 ?? null),
  });
  const temperatureUnit = unitLabel("temperature");
  if (!measured) {
    const x = { id: along, label: along === "temperature" ? "Temperature" : "Density",
      unit: along === "temperature" ? temperatureUnit : "atoms per σ³", values: xs };
    return { along, measured, charts: xs.length > 1 ? [{ key: "all", x, y: lines.map((v) => curve(v, xs)) }] : [] };
  }
  const charts = densities.flatMap((density): SweepChart[] => {
    const points = temperatures
      .flatMap((t) => {
        const mean = at(settled, t, density)?.stat.mean;
        return mean == null || at(cells, t, density)?.stat.mean == null ? [] : [{ t, mean }];
      })
      .sort((a, b) => a.mean - b.mean);
    if (points.length === 0) return [];
    const x = { id: "temperature", label: "Measured mean temperature", unit: temperatureUnit, values: points.map((p) => p.mean) };
    return [{ key: String(density), x, y: [curve(density, points.map((p) => p.t))] }];
  });
  return { along, measured, charts };
}
