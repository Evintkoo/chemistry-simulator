import { expect, it } from "vitest";
import { storedTable } from "./storedTable.ts";

it("turns rows into columns, the first one the x axis", () => {
  const table = storedTable(["step", "e_total"], Float64Array.of(0, -1, 10, -2));
  expect(table.x).toEqual({ id: "step", label: "step", unit: "", values: Float64Array.of(0, 10) });
  expect(table.y.map((c) => [c.id, [...c.values]])).toEqual([["e_total", [-1, -2]]]);
});

it("refuses a table without columns", () => {
  expect(() => storedTable([], Float64Array.of())).toThrow("a stored table needs columns");
});
