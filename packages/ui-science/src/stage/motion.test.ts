import { describe, expect, it } from "vitest";
import { frameInterval, glideTime, moveAtoms, planMotion } from "./motion.ts";

const box = [10, 10, 10] as const;
const plan = (from: number[], to: number[], cell: typeof box | null) => {
  const start = Float32Array.from(from);
  const delta = new Float32Array(from.length);
  planMotion(start, Float32Array.from(to), delta, cell);
  const at = (t: number) => {
    const out = new Float32Array(from.length);
    moveAtoms(start, delta, t, out, cell);
    return Array.from(out);
  };
  return at;
};

describe("motion", () => {
  it("crosses the periodic boundary the short way", () => {
    const at = plan([9.75, 0.25, 5], [0.25, 9.75, 5], box);
    expect(at(0)).toEqual([9.75, 0.25, 5]);
    expect(at(0.25)).toEqual([9.875, 0.125, 5]);
    expect(at(0.75)).toEqual([0.125, 9.875, 5]);
    expect(at(1)).toEqual([0.25, 9.75, 5]);
  });

  it("jumps when the step is too large to be motion", () => {
    expect(plan([1, 1, 1], [4, 1, 1], box)(0)).toEqual([4, 1, 1]);
  });

  it("moves in a straight line without a cell", () => {
    expect(plan([0, 0, 0], [1, 0, 0], null)(0.5)).toEqual([0.5, 0, 0]);
  });

  it("follows the pace of the frames", () => {
    expect(frameInterval(0, 33)).toBe(33);
    expect(frameInterval(100, 200)).toBeCloseTo(130, 9);
    expect(frameInterval(0, 5000)).toBe(700);
  });

  it("never glides for longer than the last gap", () => {
    // Slow frames, then fast ones: the mean is still long, the glide is not.
    expect(glideTime(frameInterval(700, 33), 33)).toBe(33);
    expect(glideTime(40, 5000)).toBe(40);
  });
});
