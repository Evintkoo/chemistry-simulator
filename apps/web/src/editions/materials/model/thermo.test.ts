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
    step: "1", time: "tau", potential: "epsilon", kinetic: "epsilon", total: "epsilon", temperature: "epsilon/k_B",
    pressure: "epsilon/sigma^3", px: "m*sigma/tau", py: "m*sigma/tau", pz: "m*sigma/tau",
  });
});

it("thermo units of an MC run: moves on the x axis and no time", () => {
  expect(units(MC)).toEqual({
    move: "moves", potential: "epsilon", temperature: "epsilon/k_B", pressure: "epsilon/sigma^3",
    acceptance: "1", step_size: "sigma",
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
