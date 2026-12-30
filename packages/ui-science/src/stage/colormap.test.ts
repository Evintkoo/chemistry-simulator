import { describe, expect, it } from "vitest";
import { easeRange, hexRgb, scalarRange, STOPS, writeColor } from "./colormap.ts";

const color = (t: number) => {
  const out = new Float32Array(3);
  writeColor(t, out, 0);
  return Array.from(out);
};
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 5));

describe("colormap", () => {
  it("clamps to its ends and treats NaN as the low end", () => {
    close(color(-3), hexRgb(STOPS[0]));
    close(color(Number.NaN), hexRgb(STOPS[0]));
    close(color(7), hexRgb(STOPS.at(-1)!));
    close(color(0.5), hexRgb(STOPS[2]));
  });

  it("ignores outliers in the range", () => {
    const values = Array.from({ length: 101 }, (_, i) => (i === 100 ? 1e9 : i));
    expect(scalarRange(values)).toEqual([2, 98]);
    expect(scalarRange([])).toEqual([0, 1]);
    expect(scalarRange([5, 5, Number.NaN])).toEqual([5, 6]);
  });

  it("moves the shown range a step at a time", () => {
    expect(easeRange(null, [1, 2])).toEqual([1, 2]);
    expect(easeRange([0, 10], [10, 20], 0.5)).toEqual([5, 15]);
  });
});
