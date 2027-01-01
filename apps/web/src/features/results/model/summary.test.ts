import { expect, it } from "vitest";
import { arrangeSummary, fieldNumbers, summaryLabel, withErrors } from "./summary.ts";

it("names stored keys in words", () => {
  expect(["e_total", "n_ao", "nucleus.0.x", "potential_tau_int", "temperature_mean", "brand_new_key"].map(summaryLabel)).toEqual([
    "Total energy", "Basis functions", "Nucleus 1 x", "Potential energy autocorrelation length", "Mean temperature", "Brand new key",
  ]);
});

it("puts the results first and the bookkeeping apart", () => {
  const rows = ["cell_x", "potential_stderr", "nucleus.0.charge", "pressure_mean", "potential_mean", "potential_blocks", "dt", "e_total"]
    .map((label) => ({ label, value: 1, unit: "1", status: "accepted" as const }));
  const { main, details } = arrangeSummary(rows);
  expect(main.map((r) => [r.name, r.label])).toEqual([
    ["e_total", "Total energy"], ["potential_mean", "Mean potential energy"],
    ["potential_stderr", "Potential energy standard error"], ["pressure_mean", "Mean pressure"],
  ]);
  expect(details.map((r) => r.name)).toEqual(["cell_x", "nucleus.0.charge", "potential_blocks", "dt"]);
});

it("names the SCF iteration values", () => {
  expect(["delta_e", "delta_p", "residual", "diis_size"].map(summaryLabel)).toEqual(["Energy change", "Density change", "Residual", "DIIS history size"]);
});

it("folds a standard error under its mean", () => {
  const row = (name: string, value: number) => ({ name, label: name, value, unit: "u", status: "accepted" as const });
  expect(withErrors([row("temperature_mean", 1.2), row("temperature_stderr", 0.00145739), row("diffusion_stderr", 1)]))
    .toEqual([{ ...row("temperature_mean", 1.2), hint: "standard error 0.0015" }, row("diffusion_stderr", 1)]);
});

it("says a mean is still settling while its run has fewer than 8 blocks", () => {
  const rows = [["potential_mean", -5], ["potential_blocks", 1], ["pressure_mean", 1], ["pressure_blocks", 8]]
    .map(([label, value]) => ({ label: label as string, value: value as number, unit: "", status: "accepted" as const }));
  const all = arrangeSummary(rows);
  const shown = withErrors(all.main, [...all.main, ...all.details]);
  expect(shown.map((r) => r.hint)).toEqual(["Still settling: run longer for a reliable average", undefined]);
});

it("leads a field with its electrons, or with its orbital and keeps the zero integral for last", () => {
  const rows = (unit: string) => ["grid_integral", "min", "max"].map((name) => ({ name, label: name, value: 2, unit, status: "accepted" as const }));
  expect(fieldNumbers(rows("")).main.map((r) => r.label)).toEqual(["Electrons (integral over the grid)", "min", "max"]);
  const orbital = fieldNumbers(rows("bohr³ᐟ²"), { orbital_index: 4 });
  expect(orbital.main.map((r) => [r.label, r.name === "orbital" ? r.value : null])).toEqual([["Orbital", 5], ["min", null], ["max", null]]);
  expect(orbital.last.map((r) => r.name)).toEqual(["grid_integral"]);
  expect(fieldNumbers(rows("").slice(1)).main).toHaveLength(2);
});

it("names no orbital when the run says none", () => {
  const rows = ["grid_integral", "min"].map((name) => ({ name, label: name, value: 2, unit: "bohr", status: "accepted" as const }));
  expect(fieldNumbers(rows, {}).main.map((r) => r.name)).toEqual(["min"]);
});
