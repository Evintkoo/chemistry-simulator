import type { ResultManifest } from "@bstudio/contracts";
import { thermoTable } from "../../model/thermo.ts";

export const md = thermoTable(
  ["step", "time", "potential", "kinetic", "total", "temperature", "pressure", "px", "py", "pz"],
  Float64Array.from([10, 0.02, -5, 2, -3, 1.1, 0.5, 0, 0, 0, 20, 0.04, -4.5, 1.5, -3, 0.9, 0.6, 0, 0, 0]),
);
export const mc = thermoTable(
  ["move", "potential", "temperature", "pressure", "acceptance", "step_size"],
  Float64Array.from([256, -5, 1.2, 0.5, 0.4, 0.1, 512, -5.5, 1.2, 0.4, 0.45, 0.1]),
);

const scalar = (value: number, units = "1") => ({ value, units });
export const summary = {
  potential_mean: scalar(-4.75, "epsilon"), potential_stderr: scalar(0.25, "epsilon"), potential_tau_int: scalar(1.5),
  potential_blocks: scalar(32), temperature_mean: scalar(1, "epsilon/k_B"), temperature_tau_int: scalar(2), temperature_blocks: scalar(4),
} as unknown as ResultManifest["summary"];
