import { expect, it } from "vitest";
import { CHARTS, placeOf, stepAt, storedSeries } from "./chartSpecs.ts";

const column = (id: string, values: number[]) => ({ id, label: id, unit: "", values });
const table = { x: column("step", [0, 10, 20, 30, 40]), y: [column("potential", [1, 2, 3, 4, 5]), column("total", [9, 9, 9, 9, 9])] };

it("draws the stored columns a chart has, under the names the live chart used", () => {
  expect(storedSeries(table, CHARTS.md![0]!).map((s) => s.label)).toEqual(["Total energy", "Potential energy"]);
  expect(storedSeries(table, CHARTS.md![1]!)).toEqual([]);
});

it("places a step among the rows and finds the step at a place", () => {
  expect([placeOf(table.x.values, 0), placeOf(table.x.values, 25), placeOf(table.x.values, 40)]).toEqual([0, 0.5, 1]);
  expect([stepAt(table.x.values, -1), stepAt(table.x.values, 0.6), stepAt(table.x.values, 2)]).toEqual([0, 20, 40]);
});

it("marks the end of a run that stored one row", () => {
  expect(placeOf([0], 5)).toBe(1);
});
