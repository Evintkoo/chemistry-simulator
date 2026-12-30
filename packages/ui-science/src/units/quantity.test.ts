import { describe, expect, it } from "vitest";
import { formatQuantity, titleWithValidity } from "./quantity.ts";

describe("formatQuantity", () => {
  it("never hides a missing or non-finite value", () => {
    expect(formatQuantity(null, "eV")).toEqual({ text: "—", accessible: "not available" });
    expect(formatQuantity(-0, "eV").text).toBe("-0 eV");
    expect(formatQuantity(Number.NaN, "eV").text).toBe("NaN eV");
    expect(formatQuantity(Number.POSITIVE_INFINITY, "eV").text).toBe("Infinity eV");
    expect(formatQuantity(2.5, "1").text).toBe("2.5");
    expect(formatQuantity(1234567, "eV", 3, "scientific").text).toBe("1.23e+6 eV");
  });

  it("adds a word to every title that is not accepted", () => {
    expect((["accepted", "partial", "invalid", "nonconverged", "unavailable"] as const).map((v) => titleWithValidity("E", v)))
      .toEqual(["E", "E (Partial)", "E (Invalid)", "E (Not converged)", "E (Not available)"]);
  });
});
