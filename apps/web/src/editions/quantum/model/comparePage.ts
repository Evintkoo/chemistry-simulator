// What the comparison content reads: the stored config and limitations of every compared run.
import type { ArtifactListResponse, ComparisonResponse } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";
import { compareRows, modelsDiffer, type CompareRow } from "./compare.ts";

export type CompareData = {
  rows: CompareRow[]; modelsDiffer: boolean; differences: ComparisonResponse["differences"]; limitations: string[];
};

export function compareFlow(comparison: ComparisonResponse): Flow<CompareData> {
  const ids = comparison.series.map((s) => s.attemptId);
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const next = ids[replies.length];
    if (next !== undefined) return { effect: { call: "listArtifacts", args: [next] } };
    const lists = replies.map((r) => (r as { ok: true; value: ArtifactListResponse }).value);
    const configs = new Map(ids.map((id, i) => [id, lists[i]!.config]));
    return {
      done: {
        rows: compareRows(comparison, configs),
        modelsDiffer: modelsDiffer(comparison),
        differences: comparison.differences,
        limitations: [...new Set(lists.flatMap((l) => l.manifest?.limitations ?? []))],
      },
    };
  };
}
