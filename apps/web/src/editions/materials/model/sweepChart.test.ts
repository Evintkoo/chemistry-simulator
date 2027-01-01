import { expect, it } from "vitest";
import { sweepCharts } from "./sweepChart.ts";
import type { SweepCell as SweepCellType } from "./sweep.ts";

const cell = (temperature: number, density: number, mean: number | null) =>
  ({ temperature, density, used: mean === null ? 0 : 1, excluded: [], stat: { n: mean === null ? 0 : 1, mean, ci95: null } });
const cells = [cell(1, 0.7, -5), cell(2, 0.7, -4), cell(1, 0.8, -6), cell(2, 0.8, -5)];

it("plots a held temperature as set, one curve per density in one chart", () => {
  const got = sweepCharts(cells, "potential_mean", null);
  expect(got).toMatchObject({ along: "temperature", measured: false });
  expect(got.charts.map((c) => [c.x.values, c.y.map((y) => y.label)])).toEqual([[[1, 2], ["Density 0.7", "Density 0.8"]]]);
});

it("plots a starting temperature against what each run settled at, one chart per density", () => {
  const settled = [cell(1, 0.7, 0.5), cell(2, 0.7, 1.1), cell(1, 0.8, null), cell(2, 0.8, 0.9)];
  const got = sweepCharts(cells, "potential_mean", settled);
  expect(got.measured).toBe(true);
  expect(got.charts.map((c) => [c.key, c.x.label, c.x.values, c.y[0]!.values])).toEqual([
    ["0.7", "Measured mean temperature", [0.5, 1.1], [-5, -4]],
    ["0.8", "Measured mean temperature", [0.9], [-5]],
  ]);
});

it("keeps the starting temperature when the temperature itself is the quantity, or along density", () => {
  expect(sweepCharts(cells, "temperature_mean", cells).measured).toBe(false);
  expect(sweepCharts([cell(1, 0.7, -5), cell(1, 0.8, -6)], "potential_mean", cells)).toMatchObject({ along: "density", measured: false });
});

it("leaves a gap where the sweep has no run, and draws no curve of a single point", () => {
  const cell = (temperature: number, density: number) =>
    ({ temperature, density, stat: { mean: temperature + density, ci95: null } }) as unknown as SweepCellType;
  const holes = sweepCharts([cell(1, 0.5), cell(2, 0.8)], "pressure_mean", null);
  expect(holes.charts[0]!.y.map((c) => [c.values, c.ci95])).toEqual([[[1.5, null], [null, null]], [[null, 2.8], [null, null]]]);
  expect(sweepCharts([cell(1, 0.5)], "pressure_mean", null).charts).toEqual([]);
});
