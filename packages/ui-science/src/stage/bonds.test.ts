import { expect, it } from "vitest";
import { findBonds } from "./bonds.ts";

it("joins the atoms of water and not the two hydrogens", () => {
  const water = [0, 0, 0, 0.96, 0, 0, -0.24, 0.93, 0];
  expect(Array.from(findBonds(water, [0.66, 0.31, 0.31]))).toEqual([0, 1, 0, 2]);
});
