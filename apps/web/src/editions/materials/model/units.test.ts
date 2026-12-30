import { describe, expect, it } from "vitest";
import { engineUnit, unitLabel } from "./units.ts";

// A literal copy of plan 02 "Output units" (summary and column rows).
const ENGINE: readonly (readonly [string, readonly string[]])[] = [
  ["epsilon", ["potential_mean", "potential_stderr", "energy_potential_final", "lj_epsilon", "vacancy_formation_energy", "virial_pristine"]],
  ["epsilon/k_B", ["temperature_mean", "temperature_stderr"]],
  ["epsilon/sigma^3", ["pressure_mean", "pressure_stderr"]],
  ["sigma", ["cell_x", "cell_y", "cell_z", "lj_sigma", "lj_cutoff", "max_displacement"]],
  ["sigma^3", ["volume"]],
  ["tau", ["dt"]],
  ["sigma^2/tau", ["diffusion", "diffusion_stderr", "diffusion_ci_low", "diffusion_ci_high"]],
  ["1", ["potential_tau_int", "temperature_blocks", "mc_acceptance", "nve_max_energy_dev_over_max_e0_k0", "lj_cutoff_mode"]],
  ["1", ["step", "acceptance"]],
  ["moves", ["move"]],
  ["tau", ["time"]],
  ["epsilon", ["potential", "kinetic", "total", "energy"]],
  ["epsilon/k_B", ["temperature"]],
  ["epsilon/sigma^3", ["pressure"]],
  ["m*sigma/tau", ["px", "py", "pz"]],
  ["sigma", ["step_size"]],
  ["epsilon/sigma", ["max_force"]],
  ["sigma", ["r"]],
  ["1", ["g"]],
  ["tau", ["lag_time"]],
  ["sigma^2", ["msd"]],
];

describe("unit labels", () => {
  it("has every engine name with the engine's text", () => {
    expect(ENGINE.flatMap(([, names]) => names)).toHaveLength(46);
    for (const [unit, names] of ENGINE) {
      for (const name of names) expect([name, engineUnit(name)]).toEqual([name, unit]);
    }
  });

  it("has the browser-only names", () => {
    expect(["distance", "displacement"].map(engineUnit)).toEqual(["sigma", "sigma"]);
    expect(["pressure_tau_int", "potential_blocks", "temperature_stderr"].map(engineUnit)).toEqual(["1", "1", "epsilon/k_B"]);
  });

  it("shows the engine's words as symbols", () => {
    expect(["temperature", "msd", "px"].map(unitLabel)).toEqual(["ε/kB", "σ²", "m·σ/τ"]);
  });

  it("refuses an unknown name", () => {
    for (const name of ["banana", "banana_mean", "toString", ""]) expect(() => unitLabel(name)).toThrow();
  });
});
