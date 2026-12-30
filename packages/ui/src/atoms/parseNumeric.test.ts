import { expect, test } from "vitest";
import { parseNumeric } from "./parseNumeric.ts";

test("parses without changing the input", () => {
  expect(parseNumeric("1e999")).toEqual({ kind: "non_finite" });
  expect(parseNumeric("NaN")).toEqual({ kind: "non_finite" });
  expect(parseNumeric("0x10").kind).toBe("invalid");
  expect(parseNumeric("1e").kind).toBe("incomplete");
  expect(parseNumeric("-0.0")).toEqual({ kind: "ok", value: -0 });
});

test.each([
  ["5", { kind: "out_of_range", value: 5 }],
  ["0", { kind: "out_of_range", value: 0 }],
  ["1", { kind: "ok", value: 1 }],
  ["4", { kind: "ok", value: 4 }],
  ["", { kind: "empty" }],
  ["1,5", { kind: "invalid" }],
])("%j between 1 and 4", (raw, expected) => {
  expect(parseNumeric(raw, { min: 1, max: 4 })).toEqual(expected);
});
