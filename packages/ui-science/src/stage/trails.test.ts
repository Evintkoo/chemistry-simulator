import { expect, it } from "vitest";
import { fastAtoms, trailSegments } from "./trails.ts";

it("follows each atom through its states and skips jumps across the cell", () => {
  const history = [Float32Array.of(0, 0, 0), Float32Array.of(0.5, 0, 0), Float32Array.of(9, 0, 0)];
  const segments = trailSegments(history, Float32Array.of(9.5, 0, 0), [0]);
  expect(segments.map((s) => [s.from[0], s.to[0]])).toEqual([[0, 0.5], [9, 9.5]]);
  expect(segments[1]!.alpha[1]).toBeGreaterThan(segments[0]!.alpha[1]);
});

it("chooses the fast atoms of a large system", () => {
  const speed = Array.from({ length: 70 }, (_, i) => (i === 42 ? 9 : i / 100));
  expect(fastAtoms(70, speed)).toHaveLength(10);
  expect(fastAtoms(70, speed)[0]).toBe(42);
  expect(fastAtoms(3, null)).toEqual([0, 1, 2]);
});
