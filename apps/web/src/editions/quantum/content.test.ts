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
