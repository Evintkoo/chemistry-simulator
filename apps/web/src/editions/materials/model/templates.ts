// The three starter settings (decision E2). Every field of the form has a value, shown or not.
import type { LjRaw } from "./ljForm.ts";

const common = {
  sigma: "1", epsilon: "1", cutoff: "2.5", skin: "0.3", cutoffMode: "force_shift", neighbors: "verlet",
  temperature: "1.2", seed: "1", dt: "0.002", steps: "10000", moves: "200000", initialStep: "0.1",
  forceTol: "1e-6", energyTol: "1e-10", maxSteps: "5000", memoryMib: "1024", removeCom: false, tuneMoves: true,
} as const;

export const starterNve: LjRaw = {
  ...common, ensemble: "nve", warmup: "2000", thermoStride: "10", trajectoryStride: "50", removeCom: true,
};
export const starterMc: LjRaw = {
  ...common, ensemble: "mc", neighbors: "direct", warmup: "50000", thermoStride: "256", trajectoryStride: "2560",
};
export const starterRelax: LjRaw = {
  ...common, ensemble: "relax", warmup: "0", thermoStride: "1", trajectoryStride: "1",
};

export const templates: Readonly<Record<LjRaw["ensemble"], LjRaw>> = { nve: starterNve, mc: starterMc, relax: starterRelax };
