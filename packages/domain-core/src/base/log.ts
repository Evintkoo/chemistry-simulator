// One JSON object per line; only listed fields get through, so names and paths cannot leak by accident.
export type LogLevel = "debug" | "info" | "warn" | "error";

export const LOG_FIELDS: readonly string[] = [
  "job_id", "attempt_id", "method", "route", "status", "duration_ms", "reason", "edition", "action", "limit",
  "from", "to", "outcome", "code", "wall_ms", "rss_peak_mib", "slots", "budget_mib", "interrupted_count", "kind",
  "expected", "actual", "replayed", "step", "fingerprint", "engine_version", "digest", "state", "bytes",
  "project_id", "count", "line",
];

export function logLine(
  level: LogLevel,
  event: string,
  fields: Readonly<Record<string, string | number | boolean | null>>,
  base: { ts: string; service: "app" | "engine"; version: string; trace_id: string },
): string {
  const allowed = Object.fromEntries(Object.entries(fields).filter(([key]) => LOG_FIELDS.includes(key)));
  const { ts, service, version, trace_id } = base;
  return JSON.stringify({ ts, level, event, service, version, trace_id, ...allowed });
}
