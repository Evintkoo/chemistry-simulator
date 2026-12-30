import { expect, it } from "vitest";
import { reducedUnits } from "./units.ts";

it("explains each reduced unit it names, with the symbols the rest of the app uses", () => {
  for (const symbol of ["σ", "ε", "τ", "ε/kB"]) expect(reducedUnits("md")).toContain(symbol);
  expect(reducedUnits("md")).not.toMatch(/epsilon|sigma|k_B|\btau\b/);
});

it("says nothing of time for a run that has none", () => {
  for (const action of ["mc", "relax"]) {
    expect(reducedUnits(action)).toContain("ε/kB");
    expect(reducedUnits(action)).not.toMatch(/τ|\btime\b/);
  }
});
