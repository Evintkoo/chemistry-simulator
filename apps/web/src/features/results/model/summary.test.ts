import { expect, it } from "vitest";
import { arrangeSummary, summaryLabel } from "./summary.ts";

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
