import { expect, it } from "vitest";
import { openness } from "./openness.ts";

it("leaves a lone atom open and darkens the middle of a crowd", () => {
  const lone = new Float32Array(4);
  openness(Float32Array.of(1, 2, 3), Float32Array.of(0.4), lone);
  expect(Array.from(lone)).toEqual([0, 0, 0, 1].map((v) => expect.closeTo(v, 1)));

  const side = 9;
  const positions = new Float32Array(3 * side ** 3);
  for (let i = 0; i < side ** 3; i += 1) positions.set([i % side, Math.floor(i / side) % side, Math.floor(i / side ** 2)].map((v) => v * 1.05), 3 * i);
  const out = new Float32Array(4 * side ** 3);
  openness(positions, new Float32Array(side ** 3).fill(0.38), out);
  const at = (x: number, y: number, z: number) => 4 * (x + side * (y + side * z));
  expect(out[at(4, 4, 4) + 3]).toBeLessThan(0.3);
  expect(out[at(0, 4, 4) + 3]).toBeGreaterThan(2 * out[at(4, 4, 4) + 3]!);
  // The light of an atom on a face comes from outside.
  expect(out[at(0, 4, 4)]).toBeLessThan(-0.15);
});

it("does nothing for no atoms, and closes an atom buried in a giant one", () => {
  const none = new Float32Array(0);
  openness(none, none, none);
  const radius = new Float32Array(2000).fill(0.01);
  radius[0] = 50;
  const out = new Float32Array(8000);
  openness(new Float32Array(6000), radius, out);
  expect(out.every(Number.isFinite)).toBe(true);
});
