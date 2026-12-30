import { logLine, type LogLevel } from "@bstudio/domain-core/base";

type Ids = { readonly trace_id?: string; readonly job_id?: string; readonly attempt_id?: string };

// Closed union: free text cannot be logged.
export type LogEvent =
  & Ids
  & (
    | { event: "http_request"; method: string; route: string; status: number; duration_ms: number }
    | { event: "request_refused"; reason: "host" | "origin" }
    | { event: "job_submitted"; edition: string; action: string }
    | { event: "submit_refused"; edition: string; action: string; limit: string }
    | { event: "attempt_state"; from: string; to: string }
    | {
      event: "attempt_terminal";
      from: string;
      to: string;
      outcome: string;
      code: string | null;
      wall_ms: number | null;
      rss_peak_mib: number | null;
    }
    | { event: "scheduler_started"; slots: number; budget_mib: number; interrupted_count: number }
    | { event: "artifact_integrity_failed"; kind: string; expected: string; actual: string }
    | { event: "sse_open"; replayed: number }
    | { event: "sse_close"; reason: string }
    | { event: "migration_applied"; version: string; duration_ms: number }
    | { event: "engine_registered"; edition: string; engine_version: string; digest: string }
    | { event: "study_submitted"; kind: string; count: number }
    | { event: "export_state"; state: string; code: string | null; bytes: number | null; duration_ms: number }
    | { event: "project_purged"; project_id: string }
    | { event: "sweep_removed"; count: number; bytes: number }
    | { event: "worker_protocol_error"; code: string; fingerprint: string; line: number }
    | { event: "stale_commit_rejected" }
    | { event: "scheduler_lock_lost"; code: string }
    | { event: "internal_error"; fingerprint: string }
    | { event: "step"; step: string }
  );

export type Log = (e: LogEvent) => void;

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

const LEVEL: Record<LogEvent["event"], LogLevel> = {
  http_request: "info",
  request_refused: "warn",
  job_submitted: "info",
  submit_refused: "info",
  attempt_state: "info",
  attempt_terminal: "info",
  scheduler_started: "info",
  artifact_integrity_failed: "error",
  sse_open: "info",
  sse_close: "info",
  migration_applied: "info",
  engine_registered: "info",
  study_submitted: "info",
  export_state: "info",
  project_purged: "info",
  sweep_removed: "info",
  worker_protocol_error: "warn",
  stale_commit_rejected: "warn",
  scheduler_lock_lost: "error",
  internal_error: "error",
  step: "debug",
};

export function makeLog(o: {
  service: "app" | "engine";
  version: string;
  level: LogLevel;
  write?: (line: string) => void;
}): Log {
  const write = o.write ?? ((line: string) => console.log(line));
  return (e) => {
    const level = LEVEL[e.event];
    if (RANK[level] < RANK[o.level]) return;
    const { event, trace_id, ...fields } = e;
    write(logLine(level, event, fields as Record<string, string | number | null>, {
      ts: new Date().toISOString(),
      service: o.service,
      version: o.version,
      trace_id: trace_id ?? crypto.randomUUID(),
    }));
  };
}
