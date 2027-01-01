import { expect, it } from "vitest";
import { invalidCount, thermoTable } from "./thermo.ts";

const MD = ["step", "time", "potential", "kinetic", "total", "temperature", "pressure", "px", "py", "pz"];
const MC = ["move", "potential", "temperature", "pressure", "acceptance", "step_size"];
const units = (columns: string[]) => {
  const t = thermoTable(columns, new Float64Array(columns.length));
  return Object.fromEntries([t.x, ...t.y].map((c) => [c.id, c.unit]));
};

it("thermo units of an MD run", () => {
  expect(units(MD)).toEqual({
    step: "", time: "τ", potential: "ε", kinetic: "ε", total: "ε", temperature: "ε/kB",
    pressure: "ε/σ³", px: "m·σ/τ", py: "m·σ/τ", pz: "m·σ/τ",
  });
});

it("thermo units of an MC run: moves on the x axis and no time", () => {
  expect(units(MC)).toEqual({
    move: "moves", potential: "ε", temperature: "ε/kB", pressure: "ε/σ³",
    acceptance: "", step_size: "σ",
  });
  const t = thermoTable(MC, Float64Array.from([10, -1, 1.2, 3, 0.5, 0.1]));
  expect(t.x.id).toBe("move");
  expect(t.y.map((c) => c.id)).not.toContain("time");
});

it("splits the flat rows into columns, each value under its own name", () => {
  const t = thermoTable(["step", "potential", "kinetic"], Float64Array.from([10, -2, 1, 20, -3, 4]));
  expect(Array.from(t.x.values as Float64Array)).toEqual([10, 20]);
  expect(t.y.map((c) => [c.id, Array.from(c.values as Float64Array)])).toEqual([["potential", [-2, -3]], ["kinetic", [1, 4]]]);
});

it("counts non-finite values per column", () => {
  const t = thermoTable(["step", "potential", "kinetic"], Float64Array.from([10, NaN, 1, 20, -3, 4]));
  expect(invalidCount(t)).toEqual({ step: 0, potential: 1, kinetic: 0 });
});

it("names the axis in words and shows no unit for a count", () => {
  const table = thermoTable(["step", "potential"], Float64Array.of(1, -5));
  expect(table.x).toMatchObject({ label: "Step", unit: "" });
});

it("refuses a table without columns", () => {
  expect(() => thermoTable([], new Float64Array(0))).toThrow("thermo table needs columns");
});
