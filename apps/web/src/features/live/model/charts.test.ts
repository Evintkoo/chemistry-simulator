import { describe, expect, it } from "vitest";
import { chartLayout } from "./charts.ts";

const series = (values: (number | null)[], id = "a") => ({ id, label: id, values });

describe("chartLayout", () => {
  it("draws several series on one shared linear axis", () => {
    const got = chartLayout([series([-100, -100], "total"), series([-150, -130], "potential"), series([50, 30], "kinetic")], "shared");
    expect([got.low, got.high]).toEqual([-150, 50]);
    // Total stays level while the other two move.
    const ys = (id: string) => got.paths.find((p) => p.id === id)!.points.map((p) => p![1]);
    expect(new Set(ys("total")).size).toBe(1);
    expect(new Set(ys("kinetic")).size).toBe(2);
  });

  it("starts a positive quantity at zero, so that noise looks like noise", () => {
    const got = chartLayout([series([1.19, 1.21])], "zero");
    expect(got.low).toBe(0);
    expect(got.paths[0]!.points[0]![1]).toBeLessThan(0.05);
  });

  it("uses powers of ten for a quantity that falls by orders of magnitude", () => {
    const got = chartLayout([series([-0.5, 1e-4, 0, 3e-9])], "log");
    expect([got.low, got.high]).toEqual([1e-9, 1]);
    // A zero has no logarithm: the line stops there instead of dropping to an invented floor.
    expect(got.paths[0]!.points.map((p) => p === null)).toEqual([false, false, true, false]);
  });

  it("has nothing to draw without values", () => {
    expect(chartLayout([series([null])], "shared")).toEqual({ low: null, high: null, paths: [{ id: "a", points: [null] }] });
  });
});

it("draws temperatures over a range around their values, never a flat line stretched to fill the plot", () => {
  const of = (values: number[]) => chartLayout([{ id: "t", label: "T", values }], "around");
  expect([of([1, 1.5]).low, of([1, 1.5]).high]).toEqual([0.95, 1.55]);
  // Values that hardly differ keep a fifth of their size as the range.
  const flat = of([1.2, 1.2]);
  expect([flat.low, flat.high].map((v) => Number(v!.toFixed(3)))).toEqual([1.08, 1.32]);
  expect(of([0, 0]).high).toBeGreaterThan(of([0, 0]).low!);
});

it("puts a single value at the end of the axis", () => {
  expect(chartLayout([{ id: "a", label: "A", values: [2] }], "shared").paths[0]!.points[0]![0]).toBe(1);
});
