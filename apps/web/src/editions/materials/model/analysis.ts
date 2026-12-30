import type { AttemptSnapshot, ResultManifest, SeriesTable } from "@bstudio/contracts";

export type PanelState<T> =
  | { kind: "ready"; value: T }
  | { kind: "not_computed" }
  | { kind: "running"; attemptId: string }
  | { kind: "unavailable"; reason: string }
  | { kind: "failed"; code: string };

/** A succeeded analysis whose rows are not read yet is still running for the panel. */
export function analysisState(attempt: AttemptSnapshot | null, table: SeriesTable | null): PanelState<SeriesTable> {
  if (attempt === null) return { kind: "not_computed" };
  if (attempt.state === "failed" || attempt.state === "cancelled" || attempt.state === "interrupted" || attempt.state === "nonconverged") {
    return { kind: "failed", code: attempt.errorCode ?? attempt.state };
  }
  if (attempt.state === "succeeded" && table !== null) return { kind: "ready", value: table };
  return { kind: "running", attemptId: attempt.id };
}

export function analysisDefinition(kind: "rdf" | "msd", cell: readonly [number, number, number], frames: number): Record<string, unknown> {
  return kind === "rdf"
    ? { kind, bins: 200, r_max: Math.min(...cell) / 2 }
    : { kind, max_lag_frames: Math.floor(frames / 2) };
}

// The engine's reasons (manifest limitation "diffusion_unavailable: <reason>").
const REASONS: Record<string, string> = {
  too_few_frames: "fewer than 100 frames or a fit window under 10 lags",
  non_uniform_times: "the frames are not evenly spaced in time",
  msd_below_sigma2: "the mean squared displacement is below sigma^2 where the fit starts",
  not_diffusive: "the mean squared displacement does not grow linearly with time",
};
const PREFIX = "diffusion_unavailable: ";

export function diffusionText(
  summary: ResultManifest["summary"],
  limitations: readonly string[],
): { value: number; stderr: number; lo: number; hi: number } | { reason: string } {
  const read = (name: string) => (summary as Record<string, { value: number } | undefined>)[name]?.value;
  const value = read("diffusion");
  const stderr = read("diffusion_stderr");
  const lo = read("diffusion_ci_low");
  const hi = read("diffusion_ci_high");
  if (value !== undefined && stderr !== undefined && lo !== undefined && hi !== undefined) return { value, stderr, lo, hi };
  const code = limitations.find((l) => l.startsWith(PREFIX))?.slice(PREFIX.length);
  return { reason: code === undefined ? "the analysis reported no diffusion value" : (REASONS[code] ?? code) };
}
