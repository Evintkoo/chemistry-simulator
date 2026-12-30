import { expect, it } from "vitest";
import { pickId } from "./picking.ts";
import { atom } from "./testdata/atoms.ts";

it("maps an instance to its atom id", () => {
  const atoms = Array.from({ length: 6 }, (_, i) => atom(100 + i));
  expect(pickId(0, Uint32Array.of(5), atoms)).toBe(105);
  expect(pickId(9, Uint32Array.of(5), atoms)).toBeNull();
});
