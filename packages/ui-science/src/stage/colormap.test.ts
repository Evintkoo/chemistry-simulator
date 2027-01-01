import { describe, expect, it } from "vitest";
import { easeRange, hexRgb, scalarRange, STOPS, writeColor } from "./colormap.ts";

const color = (t: number) => {
  const out = new Float32Array(3);
  writeColor(t, out, 0);
  return Array.from(out);
};
const expectClose = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 5));

/** Full color vision and the three dichromacies (Machado et al. 2009, on linear RGB). */
const VISION: Record<string, number[]> = {
  full: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const luminance = (hex: string, m: number[]) => {
  const [r, g, b] = hexRgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const at = (i: number) => m[i]! * r + m[i + 1]! * g + m[i + 2]! * b;
  return 0.2126 * at(0) + 0.7152 * at(3) + 0.0722 * at(6);
};

describe("colormap", () => {
  it.each(Object.entries(VISION))("gets lighter from stop to stop for %s vision", (_, m) => {
    const values = STOPS.map((stop) => luminance(stop, m));
    values.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(values[i]! * 1.08));
  });

  it("clamps to its ends and treats NaN as the low end", () => {
    expectClose(color(-3), hexRgb(STOPS[0]));
    expectClose(color(Number.NaN), hexRgb(STOPS[0]));
    expectClose(color(7), hexRgb(STOPS.at(-1)!));
    expectClose(color(0.5), hexRgb(STOPS[2]));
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
