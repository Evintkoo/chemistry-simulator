import { expect, it } from "vitest";
import { unitText } from "./units.ts";

it("writes the engine's unit words as symbols and leaves every other unit", () => {
  expect(["epsilon/k_B", "sigma^2/tau", "hartree", "1"].map(unitText)).toEqual(["ε/kB", "σ²/τ", "hartree", "1"]);
});
