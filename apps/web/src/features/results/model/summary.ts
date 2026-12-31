// Readable names for the summary keys the engines write. The raw keys stay in every export.
import type { MetricValueProps } from "@bstudio/contracts";

const NAMES: Readonly<Record<string, string>> = {
  e_total: "Total energy", e_electronic: "Electronic energy", e_nuclear: "Nuclear repulsion energy",
  potential: "Potential energy", energy_potential: "Potential energy", energy_total: "Total energy", temperature: "Temperature", pressure: "Pressure",
  nve_max_energy_dev_over_max_e0_k0: "Largest relative energy drift", energy_potential_final: "Final potential energy",
  mc_acceptance: "Acceptance ratio", vacancy_formation_energy: "Vacancy formation energy", virial_pristine: "Pristine cell virial",
  diffusion: "Diffusion coefficient", diffusion_stderr: "Diffusion coefficient standard error",
  diffusion_ci_low: "Diffusion coefficient, lower bound", diffusion_ci_high: "Diffusion coefficient, upper bound",
  max_displacement: "Largest displacement", volume: "Cell volume", grid_integral: "Integral over the grid",
  max: "Largest value", min: "Smallest value",
  cell_x: "Cell length x", cell_y: "Cell length y", cell_z: "Cell length z", dt: "Time step",
  lj_sigma: "Lennard-Jones sigma", lj_epsilon: "Lennard-Jones epsilon", lj_cutoff: "Cutoff radius", lj_cutoff_mode: "Cutoff mode code",
  n_electrons: "Electrons", n_occupied: "Occupied orbitals", n_ao: "Basis functions", rank: "Independent basis functions",
  iterations: "SCF iterations", trace_error: "Electron count error", idempotency_error: "Idempotency error",
  delta_e: "Energy change", delta_p: "Density change", residual: "Residual", diis_size: "DIIS history size",
  commutator_residual: "Commutator residual", orthogonality_error: "Orthogonality error",
};

// What a run result is, in reading order; everything else that is not bookkeeping follows in stored order.
const FIRST = [
  "e_total", "e_electronic", "e_nuclear", "vacancy_formation_energy", "diffusion", "potential_mean", "potential_stderr",
  "temperature_mean", "temperature_stderr", "pressure_mean", "pressure_stderr", "mc_acceptance", "energy_potential_final",
];

const BOOKKEEPING = /_(tau_int|blocks)$|^(cell|lj)_|^nucleus\.|^(dt|rank|n_ao|n_occupied|n_electrons|iterations)$|_(error|residual)$/;

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const sentence = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace(/[_.]/g, " ");

export function summaryLabel(key: string): string {
  const known = NAMES[key];
  if (known !== undefined) return known;
  const nucleus = /^nucleus\.(\d+)\.(\w+)$/.exec(key);
  if (nucleus) return `Nucleus ${Number(nucleus[1]) + 1} ${nucleus[2]}`;
  const statistic = /^(.+)_(mean|stderr|tau_int|blocks)$/.exec(key);
  const base = statistic ? NAMES[statistic[1]!] : undefined;
  if (!statistic || base === undefined) return sentence(key);
  switch (statistic[2]) {
    case "mean": return `Mean ${lower(base)}`;
    case "stderr": return `${base} standard error`;
    case "tau_int": return `${base} autocorrelation length`;
    default: return `${base} blocks`;
  }
}

export type SummaryRow = MetricValueProps & { readonly name: string };

/** Rows labelled by their raw key, split into results and bookkeeping, each with a readable label. */
export function arrangeSummary(rows: readonly MetricValueProps[]): { main: SummaryRow[]; details: SummaryRow[] } {
  const rank = (name: string) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
  const named = rows.map((r) => ({ ...r, name: r.label, label: summaryLabel(r.label) }));
  return {
    main: named.filter((r) => !BOOKKEEPING.test(r.name)).sort((a, b) => rank(a.name) - rank(b.name)),
    details: named.filter((r) => BOOKKEEPING.test(r.name)),
  };
}

export const SETTLING = "Still settling: run longer for a reliable average";
/** Below this many blocks the samples are too few and too alike for the error of their mean to be trusted. */
const BLOCKS = 8;

/** Whether the mean named `key` rests on too few blocks. `blocks` looks a value up by its summary key. */
export function settling(key: string, blocks: (key: string) => unknown): boolean {
  const count = key.endsWith("_mean") ? blocks(`${key.slice(0, -5)}_blocks`) : undefined;
  return typeof count === "number" && count < BLOCKS;
}

/** Folds each standard error under the mean it belongs to, and says where a mean is not to be relied on yet. */
export function withErrors(rows: readonly SummaryRow[], all: readonly SummaryRow[] = rows): (SummaryRow & { hint?: string })[] {
  const errors = new Map(rows.flatMap((r) => (r.name.endsWith("_stderr") ? [[r.name.slice(0, -"_stderr".length), r.value] as const] : [])));
  return rows.flatMap((r) => {
    if (r.name.endsWith("_stderr") && rows.some((other) => other.name === `${r.name.slice(0, -7)}_mean`)) return [];
    if (settling(r.name, (key) => all.find((other) => other.name === key)?.value)) return [{ ...r, hint: SETTLING }];
    const error = r.name.endsWith("_mean") ? errors.get(r.name.slice(0, -"_mean".length)) : undefined;
    return [error === undefined || error === null ? r : { ...r, hint: `standard error ${Number(error.toPrecision(2))}` }];
  });
}

/**
 * The order the key numbers of a field are read in. A density integrates to its electrons, which lead. An orbital
 * integrates to zero apart from rounding: which orbital it is leads, and the integral goes after everything else.
 */
export function fieldNumbers<T extends SummaryRow>(rows: readonly T[], config?: Record<string, unknown>): { main: T[]; last: T[] } {
  const integral = rows.find((r) => r.name === "grid_integral");
  if (integral === undefined) return { main: [...rows], last: [] };
  const others = rows.filter((r) => r !== integral);
  if (integral.unit === "" || integral.unit === "1") return { main: [{ ...integral, label: "Electrons (integral over the grid)" }, ...others], last: [] };
  const orbital = config?.["orbital_index"];
  const which = typeof orbital === "number" ? [{ name: "orbital", label: "Orbital", value: orbital + 1, unit: "", status: integral.status } as T] : [];
  return { main: [...which, ...others], last: [integral] };
}
