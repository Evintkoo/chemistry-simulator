import { expect, it } from "vitest";
import { orbitalRows } from "./orbitals.ts";

it("fills the lowest nOcc orbitals and counts from 1", () => {
  expect(orbitalRows(new Float64Array([-0.5, 0.6]), 1)).toEqual([
    { index: 1, energy: -0.5, occupancy: 2 },
    { index: 2, energy: 0.6, occupancy: 0 },
  ]);
});
