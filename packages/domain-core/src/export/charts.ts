// Which charts an export draws, from which array columns, and which rows.
import type { Validity } from "@bstudio/contracts";

export const MAX_CHART_POINTS = 5000;

export type ChartRun = {
  validity: Validity | null;
  /** The run's artifacts; `name` is the file name, `shape` is null for files that are not arrays. */
  artifacts: readonly { name: string; bytes: number; shape: readonly number[] | null }[];
  /** `thermo_columns` and `trace_columns` of the manifest summary. */
  summary: { thermo_columns?: readonly string[]; trace_columns?: readonly string[] };
};

export type ChartSpec = {
  /** `charts/{file}.svg` and `charts/{file}.json`. */
  file: string;
  title: string;
  x: { name: string; units: string };
  y: { name: string; units: string };
  log: boolean;
  artifact: string;
  /** Column of a row; -1 means the row's position (one-dimensional arrays). */
  xColumn: number;
  yColumn: number;
};

// Units of the columns are not written to files; they are the engines' output unit tables (plans 02 and 03).
const UNITS: Readonly<Record<string, string>> = {
  step: "1", acceptance: "1", move: "moves", time: "tau", potential: "epsilon", kinetic: "epsilon", total: "epsilon",
  energy: "epsilon", temperature: "epsilon/k_B", pressure: "epsilon/sigma^3", px: "m*sigma/tau", py: "m*sigma/tau",
  pz: "m*sigma/tau", step_size: "sigma", max_force: "epsilon/sigma", iter: "1", delta_p: "1", residual: "1", diis_size: "1",
  e_total: "hartree", delta_e: "hartree",
};

const axis = (name: string) => ({ name, units: UNITS[name] ?? "" });

export const safeName = (name: string): string => {
  const safe = name.replace(/[^A-Za-z0-9_.-]/g, "_");
  return safe === "" || safe === "." || safe === ".." ? "_" : safe;
};

export function chartIndices(totalRows: number): number[] {
  if (totalRows <= MAX_CHART_POINTS) return Array.from({ length: totalRows }, (_, i) => i);
  return Array.from({ length: MAX_CHART_POINTS }, (_, k) => Math.floor((k * (totalRows - 1)) / (MAX_CHART_POINTS - 1)));
}

export function planCharts(run: ChartRun): ChartSpec[] {
  const specs: ChartSpec[] = [];
  const files = new Set<string>();
  const rowsOf = (artifact: string) => run.artifacts.find((a) => a.name === artifact)?.shape?.[0];
  const add = (
    artifact: string, chart: string, x: ChartSpec["x"], y: ChartSpec["y"], xColumn: number, yColumn: number, log = false,
  ) => {
    const total = rowsOf(artifact);
    if (total === undefined) return;
    const stem = safeName(`${artifact.replace(/\.bsar$/, "")}_${chart}`);
    const file = files.has(stem) ? `${stem}_${yColumn}` : stem;
    files.add(file);
    const prefix = run.validity === "accepted" ? "" : "PARTIAL ";
    const title = `${prefix}${y.name} against ${x.name} (shown ${Math.min(total, MAX_CHART_POINTS)} of ${total} points)`;
    specs.push({ file, title, x, y, log, artifact, xColumn, yColumn });
  };

  (run.summary.thermo_columns ?? []).forEach((column, i, columns) => {
    if (i > 0) add("thermo.bsar", column, axis(columns[0]), axis(column), 0, i);
  });
  const trace = run.summary.trace_columns ?? [];
  const iter = trace.indexOf("iter");
  trace.forEach((column, i) => {
    if (i !== iter) add("scf_trace.bsar", column, axis("iter"), axis(column), iter, i, column === "residual");
  });
  const step = trace.indexOf("step");
  for (const column of ["energy", "max_force"]) {
    const i = trace.indexOf(column);
    if (step >= 0 && i >= 0) add("relax_trace.bsar", column, axis("step"), axis(column), step, i);
  }
  add("rdf.bsar", "g", { name: "r", units: "sigma" }, { name: "g", units: "1" }, 0, 1);
  add("msd.bsar", "msd", { name: "lag_time", units: "tau" }, { name: "msd", units: "sigma^2" }, 0, 1);
  add("orbital_energies.bsar", "energy", { name: "index", units: "1" }, { name: "orbital_energy", units: "hartree" }, -1, 0);
  return specs;
}

/** `rows` are the picked rows only (`chartIndices`). A non-finite value is a gap. */
export function chartPoints(spec: ChartSpec, rows: Float64Array[]): [number, number | null][] {
  return rows.map((row, i) => {
    const y = row[spec.yColumn];
    return [spec.xColumn < 0 ? i : row[spec.xColumn], Number.isFinite(y) ? y : null];
  });
}

/** A logarithmic axis is only possible when every point is positive; call this before drawing. */
export function resolveLog(spec: ChartSpec, points: readonly (readonly [number, number | null])[]): ChartSpec {
  return spec.log && points.some(([, y]) => y !== null && y <= 0) ? { ...spec, log: false } : spec;
}
