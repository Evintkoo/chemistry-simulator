import { expect, it } from "vitest";
import { atomicNumber, element } from "./elements.ts";

it("knows the elements by number and symbol", () => {
  expect(element(8).symbol).toBe("O");
  expect(element(atomicNumber("C")).radius).toBe(0.76);
  expect(element(99).symbol).toBe("?");
  expect(atomicNumber("Xx")).toBe(0);
});
