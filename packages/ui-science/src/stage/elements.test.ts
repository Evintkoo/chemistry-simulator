import { expect, it } from "vitest";
import { element, elementBySymbol } from "./elements.ts";

it("knows the elements by number and symbol", () => {
  expect(element(8).symbol).toBe("O");
  expect(elementBySymbol("C")?.radius).toBe(0.76);
  expect(element(99).symbol).toBe("?");
  expect(elementBySymbol("Xx")).toBeNull();
});
