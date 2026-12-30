import { expect, test } from "vitest";
import { sign } from "./calc.ts";

test("signs without zero", () => {
  expect(sign(3)).toBe(1);
  expect(sign(-2)).toBe(-1);
});
