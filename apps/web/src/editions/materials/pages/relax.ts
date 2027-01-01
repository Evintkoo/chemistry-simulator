// What the browser reads of a relaxation run, and how it becomes tables.
import type { ArtifactListResponse, RunConfig, SeriesTable } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";
import { unitLabel } from "../model/units.ts";
import type { RelaxFrame } from "../model/vacancy.ts";

export type RelaxData = {
  readonly list: ArtifactListResponse;
  readonly frame: RelaxFrame | null;
  /** [rows, columns] in the order of the summary's `trace_columns`. */
  readonly trace: SeriesTable | null;
};

const ARTIFACTS = ["relax_trace.bsar", "ids.bsar", "positions.bsar"];

export function relaxFlow(attemptId: string): Flow<RelaxData> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const [first, ...rows] = replies.map((r) => (r as { ok: true; value: unknown }).value);
    if (!first) return { effect: { call: "listArtifacts", args: [attemptId] } };
    const list = first as ArtifactListResponse;
    const stored = ARTIFACTS.map((name) => list.artifacts.find((a) => a.name === name)).filter((a) => a !== undefined);
    const next = stored[rows.length];
    if (next) return { effect: { call: "rows", args: [next, 0, next.shape?.[0] ?? 0] } };

    const read = (name: string) => rows[stored.findIndex((a) => a.name === name)] as Float64Array | Uint32Array | undefined;
    const ids = read("ids.bsar") as Uint32Array | undefined;
    const positions = read("positions.bsar") as Float64Array | undefined;
    const trace = read("relax_trace.bsar") as Float64Array | undefined;
    const columns = (list.manifest?.summary as { trace_columns?: string[] } | undefined)?.trace_columns;
    return {
      done: {
        list,
        frame: ids && positions ? { ids, positions } : null,
        trace: trace && columns ? traceTable(columns, trace) : null,
      },
    };
  };
}

export function traceTable(columns: readonly string[], rows: Float64Array): SeriesTable {
  const count = rows.length / columns.length;
  const [x, ...y] = columns.map((id, at) => ({
    id, label: id, unit: unitLabel(id), values: Float64Array.from({ length: count }, (_, row) => rows[row * columns.length + at]!),
  }));
  return { x: x!, y };
}

export function geometryTable(frame: RelaxFrame): SeriesTable {
  return {
    x: { id: "id", label: "atom id", unit: "", values: Array.from(frame.ids) },
    y: ["x", "y", "z"].map((axis, a) => ({
      id: axis, label: axis, unit: "σ", values: Array.from(frame.ids, (_, row) => frame.positions[3 * row + a]!),
    })),
  };
}

export const cellOf = (config: RunConfig | Record<string, unknown>): { x: number; y: number; z: number } => {
  const [x, y, z] = (config as { structure: { cell: [number, number, number] } }).structure.cell;
  return { x, y, z };
};
