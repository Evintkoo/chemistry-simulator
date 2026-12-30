import type { AttemptSnapshot, ExecutionMonitorProps, MetricValueProps, ResultManifest, SeriesTable, ValidityState } from "@bstudio/contracts";
import type { MetricsSample, StreamView } from "@bstudio/web-client";
import { canSubmit } from "@bstudio/web-client";
import { allowedActions, canResume } from "../../../app/attemptActions.ts";
import { summaryLabel } from "./summary.ts";
import { progressFraction } from "../../jobs/model/viewModels.ts";

export type MonitorProps = Omit<ExecutionMonitorProps, "onCancel" | "onRetry" | "onResume">;

export function toMonitorProps(view: StreamView): MonitorProps {
  const { snapshot, series, connectivity } = view;
  const online = canSubmit(connectivity);
  const allowed = allowedActions(snapshot.state);
  const last = series.findLast((s) => !("gap" in s));
  return {
    state: snapshot.state,
    phase: snapshot.phase,
    progress: progressFraction(snapshot.progress),
    // Stream events carry no units.
    lastMetrics: last && "values" in last ? Object.entries(last.values).map(([key, value]) => ({ label: summaryLabel(key), value, unit: "" })) : [],
    events: series.map((s) => ({ seq: s.seq, text: "gap" in s ? "Updates were missed" : `Step ${s.step}` })),
    network: connectivity,
    canCancel: online && allowed.cancel,
    canRetry: online && allowed.retry,
    canResume: online && canResume(snapshot),
    denyReason: online ? null : "Server not reachable",
  };
}

export function validityOf(snapshot: AttemptSnapshot): ValidityState {
  return snapshot.state === "nonconverged" ? "nonconverged" : (snapshot.validity ?? "unavailable");
}

const COLUMN_NAMES = new Set(["thermo_columns", "trace_columns"]);

export function toMetricRows(snapshot: AttemptSnapshot, manifest: ResultManifest | null): MetricValueProps[] {
  if (!manifest) return [];
  const status = validityOf(snapshot);
  const summary = manifest.summary as Record<string, unknown>;
  return Object.entries(summary).filter(([name]) => !COLUMN_NAMES.has(name)).map(([label, entry]) => {
    const { value, units } = entry as { value: number; units: string };
    return { label, value, unit: units, status };
  });
}

export function seriesToTable(series: readonly MetricsSample[]): SeriesTable {
  const names = [...new Set(series.flatMap((s) => ("gap" in s ? [] : Object.keys(s.values))))];
  return {
    x: { id: "step", label: "step", unit: "", values: series.map((s) => ("gap" in s ? null : s.step)) },
    y: names.map((id) => ({ id, label: id, unit: "", values: series.map((s) => ("gap" in s ? null : (s.values[id] ?? null))) })),
  };
}
