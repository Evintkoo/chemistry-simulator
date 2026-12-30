import { expect, it } from "vitest";
import { toCsv } from "./csv.ts";

it("writes header units, gaps and full precision", () => {
  const t = {
    x: { id: "s", label: "step", unit: "1", values: [0, 1, 2, 3] },
    y: [{ id: "e", label: "E", unit: "epsilon", values: [-1, null, Number.NaN, 0.1 + 0.2] }],
  };
  expect(toCsv(t)).toBe("step (1),E (epsilon)\r\n0,-1\r\n1,\r\n2,NaN\r\n3,0.30000000000000004\r\n");
});

it("escapes labels", () => {
  const header = (label: string, unit: string) => toCsv({ x: { id: "x", label, unit, values: [] }, y: [] });
  expect(header("=1+1", "")).toBe("'=1+1\r\n");
  expect(header('a,"b"', "u")).toBe('"a,""b"" (u)"\r\n');
});
