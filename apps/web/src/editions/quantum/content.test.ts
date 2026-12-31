import { expect, it } from "vitest";
import * as content from "./content.ts";

it("names no method or property the edition does not have", () => {
  const text = JSON.stringify(Object.values(content));
  for (const word of ["UHF", "MP2", "DFT", "excitation", "band gap"]) expect(text).not.toContain(word);
});

it("states the model limits", () => {
  const text = content.limits.join(" ");
  for (const word of ["closed-shell", "correlation", "STO-3G"]) expect(text.toLowerCase()).toContain(word.toLowerCase());
});

it("leaves out the engine phrases that a limit sentence already says", () => {
  const engine = ["gas phase", "fixed nuclei", "nonrelativistic", "restricted Hartree-Fock without correlation", "finite basis"];
  expect(content.uncovered(engine)).toEqual([]);
  expect(content.uncovered([...engine, "no d shells", "no d shells"])).toEqual(["no d shells"]);
});

it("points at the pages as they are now", () => {
  const text = content.tutorial.map((s) => s.body).join(" ");
  expect(text).not.toMatch(/\bDetails\b|Start page|designer page|structure page|\bproject\b/);
});
