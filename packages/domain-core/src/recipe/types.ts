// The fields of a RunConfig that the rules and the estimate read, over all actions.
export type Shell = { z: number; l: number; exponents: number[]; coefficients: number[] };

export type AnyConfig = {
  edition: "materials" | "quantum";
  action: string;
  seed: number;
  units: string;
  structure: Record<string, unknown>;
  model?: { kind: string; sigma: number; epsilon: number; cutoff: number; cutoff_mode: string };
  neighbors?: { kind: string; skin?: number };
  initial_temperature?: number;
  remove_com?: boolean;
  sampler?: { kind: string; dt?: number; steps?: number; temperature?: number; moves?: number; initial_step?: number;
    force_tol?: number; energy_tol?: number; max_steps?: number };
  sampling?: { warmup_steps: number; thermo_stride: number; trajectory_stride: number };
  execution: { memory_budget_mib: number };
  definition?: { kind: string; bins?: number; r_max?: number; max_lag_frames?: number };
  basis?: { name: string; sha256: string; shells: Shell[] };
  method?: string;
  scf?: { max_iterations: number; damping: number; energy_tol_hartree: number; density_rms_tol: number; residual_tol: number };
  algebra?: { overlap_eigenvalue_threshold: number };
  integrals?: { provider: string };
  quantity?: string;
  orbital_index?: number;
  grid?: { origin: number[]; axes: number[][]; shape: number[] };
};
