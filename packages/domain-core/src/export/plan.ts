// The files of an export ZIP, decided and size-checked before anything is written.
import { err, ok } from "../base/index.ts";
import type { DomainError, Result } from "../base/index.ts";
import { planCharts, safeName } from "./charts.ts";
import type { ChartRun, ChartSpec } from "./charts.ts";

export const MAX_EXPORT_ENTRIES = 10000;
export const MAX_EXPORT_BYTES = 2 * 1024 ** 3;
const CSV_BYTES_PER_VALUE = 25;
const CHART_BYTES = 1024 ** 2;
const CSV_FILES: Readonly<Record<string, string>> = { "thermo.bsar": "thermo.csv", "scf_trace.bsar": "scf_trace.csv" };

export type ExportRun = ChartRun & {
  attemptId: string;
  projectName: string;
  /** The uploaded structure file, if the run's structure came from one. */
  original: { bytes: number; redistributable: boolean } | null;
};

export type ExportEntry = {
  path: string;
  kind: "config" | "artifact" | "csv" | "chart_svg" | "chart_json" | "report" | "original" | "original_digest"
    | "citations" | "checksums" | "replay";
  attemptId: string | null;
  /** The artifact file this entry is a copy or a conversion of. */
  artifact?: string;
  chart?: ChartSpec;
};

export function planExport(runs: ExportRun[]): Result<ExportEntry[], DomainError> {
  if (runs.length === 0) return err({ code: "validation", message: "name at least one attempt" });
  const entries: ExportEntry[] = [];
  let bytes = 0;
  for (const run of runs) {
    const attemptId = run.attemptId;
    const add = (name: string, kind: ExportEntry["kind"], more: Partial<ExportEntry> = {}) =>
      entries.push({ path: `attempt-${safeName(attemptId)}/${name}`, kind, attemptId, ...more });
    add("config.json", "config");
    for (const artifact of run.artifacts) {
      bytes += artifact.bytes;
      add(safeName(artifact.name), "artifact", { artifact: artifact.name });
    }
    for (const artifact of run.artifacts) {
      const csv = CSV_FILES[artifact.name];
      if (csv === undefined || artifact.shape === null) continue;
      bytes += CSV_BYTES_PER_VALUE * artifact.shape.reduce((product, n) => product * n, 1);
      add(csv, "csv", { artifact: artifact.name });
    }
    for (const chart of planCharts(run)) {
      bytes += CHART_BYTES;
      add(`charts/${chart.file}.svg`, "chart_svg", { artifact: chart.artifact, chart });
      add(`charts/${chart.file}.json`, "chart_json", { artifact: chart.artifact, chart });
    }
    add("report.md", "report");
    if (run.original !== null) {
      if (run.original.redistributable) {
        bytes += run.original.bytes;
        add("input/original", "original");
      } else {
        add("input/original.sha256", "original_digest");
      }
    }
  }
  entries.push(
    { path: "citations.txt", kind: "citations", attemptId: null },
    { path: "checksums.sha256", kind: "checksums", attemptId: null },
    { path: "REPLAY.md", kind: "replay", attemptId: null },
  );
  if (entries.length > MAX_EXPORT_ENTRIES) {
    return err({ code: "payload_too_large", message: `the export would hold ${entries.length} files; at most ${MAX_EXPORT_ENTRIES}` });
  }
  if (bytes > MAX_EXPORT_BYTES) return err({ code: "payload_too_large", message: "the export could be larger than 2 GiB" });
  if (new Set(entries.map((e) => e.path)).size !== entries.length) {
    return err({ code: "validation", message: "two files of the export would have the same name" });
  }
  return ok(entries);
}
