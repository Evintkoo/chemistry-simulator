import { expect, it } from "vitest";
import { unitText } from "./units.ts";

it("writes the engine's unit words as symbols and leaves every other unit", () => {
  expect(["epsilon/k_B", "sigma^2/tau", "bohr^-3", "hartree", "1"].map(unitText)).toEqual(["ε/kB", "σ²/τ", "per bohr³", "hartree", ""]);
  expect(["bohr^-3/2", "bohr^3/2"].map(unitText)).toEqual(["bohr⁻³ᐟ²", "bohr³ᐟ²"]);
});
