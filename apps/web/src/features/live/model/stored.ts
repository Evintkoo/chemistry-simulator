// What the replay reads besides the frames: the stored curves, the frame steps and, for newer runs, the speeds.
import type { ArtifactListResponse, SeriesTable } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";
import { storedTable } from "./storedTable.ts";

export type Stored = {
  readonly curves: SeriesTable | null;
  /** The step of each stored frame. */
  readonly steps: ArrayLike<number> | null;
  /** Speed of every atom in every frame, [frames, atoms] flattened, and its range over the whole run. */
  readonly speeds: { readonly values: Float32Array | Float64Array;
    readonly atoms: number; readonly range: readonly [number, number] } | null;
};

export function rangeOf(values: ArrayLike<number>): readonly [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i]!;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  return low <= high ? [low, high] : [0, 0];
}

export function storedFlow(list: ArtifactListResponse): Flow<Stored> {
  const find = (name: string) => list.artifacts.find((a) => a.name === name && (a.shape?.[0] ?? 0) > 0);
  const curves = find("thermo.bsar") ?? find("relax_trace.bsar") ?? find("scf_trace.bsar");
  const steps = find("steps.bsar");
  const speeds = find("speeds.bsar");
  const wanted = [curves, steps, speeds].filter((a) => a !== undefined);
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const next = wanted[replies.length];
    if (next) return { effect: { call: "rows", args: [next, 0, next.shape![0]] } };
    const value = (a: (typeof wanted)[number] | undefined) => {
      const reply = a ? replies[wanted.indexOf(a)] : undefined;
      return reply?.ok ? (reply.value as Float32Array | Float64Array) : null;
    };
    const summary = list.manifest?.summary as { thermo_columns?: string[]; trace_columns?: string[] } | undefined;
    const columns = curves?.name === "thermo.bsar" ? summary?.thermo_columns : summary?.trace_columns;
    const rows = value(curves);
    const fast = value(speeds);
    return {
      done: {
        curves: rows && columns ? storedTable(columns, rows as Float64Array) : null,
        steps: value(steps),
        speeds: fast ? { values: fast, atoms: speeds!.shape![1]!, range: rangeOf(fast) } : null,
      },
    };
  };
}
