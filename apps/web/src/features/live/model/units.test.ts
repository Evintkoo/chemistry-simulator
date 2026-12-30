import { expect, it } from "vitest";
import { REDUCED_UNITS } from "./units.ts";

it("explains each reduced unit it names, with the symbols the rest of the app uses", () => {
  for (const symbol of ["σ", "ε", "τ", "ε/kB"]) expect(REDUCED_UNITS).toContain(symbol);
  expect(REDUCED_UNITS).not.toMatch(/epsilon|sigma|k_B|\btau\b/);
});
