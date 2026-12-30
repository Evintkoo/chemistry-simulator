// The one table of unit texts: plan 02 "Output units" plus the names only the browser derives.
import { unitText } from "../../../app/units.ts";

const TABLE: Readonly<Record<string, string>> = {
  step: "1", move: "moves", time: "tau", lag_time: "tau",
  potential: "epsilon", kinetic: "epsilon", total: "epsilon", energy: "epsilon", vacancy_formation_energy: "epsilon",
  virial_pristine: "epsilon", energy_potential_final: "epsilon", lj_epsilon: "epsilon",
  temperature: "epsilon/k_B", pressure: "epsilon/sigma^3",
  px: "m*sigma/tau", py: "m*sigma/tau", pz: "m*sigma/tau",
  acceptance: "1", g: "1", mc_acceptance: "1", nve_max_energy_dev_over_max_e0_k0: "1", lj_cutoff_mode: "1",
  step_size: "sigma", r: "sigma", distance: "sigma", displacement: "sigma", max_displacement: "sigma",
  cell_x: "sigma", cell_y: "sigma", cell_z: "sigma", lj_sigma: "sigma", lj_cutoff: "sigma",
  msd: "sigma^2", diffusion: "sigma^2/tau", diffusion_ci_low: "sigma^2/tau", diffusion_ci_high: "sigma^2/tau",
  max_force: "epsilon/sigma", volume: "sigma^3", dt: "tau",
};

const lookup = (name: string): string | undefined => (Object.hasOwn(TABLE, name) ? TABLE[name] : undefined);

/** The unit of a column as it is shown. */
export const unitLabel = (name: string): string => unitText(engineUnit(name));

/** The unit of a column in the engine's words, as plan 02 lists them. */
export function engineUnit(name: string): string {
  const exact = lookup(name);
  if (exact !== undefined) return exact;
  const match = /^(.+)_(mean|stderr|tau_int|blocks)$/.exec(name);
  const base = match === null ? undefined : lookup(match[1]);
  if (match === null || base === undefined) throw new Error(`no unit for "${name}"`);
  return match[2] === "mean" || match[2] === "stderr" ? base : "1";
}
