// The formation energy of a pair of relaxations: find the analysis of these two manifests, or submit it.
import type { ArtifactListResponse, AttemptSnapshot, JobListResponse, RunConfig } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";
import { findFormation } from "../model/vacancy.ts";

export type Analysis = { readonly attempt: AttemptSnapshot; readonly list: ArtifactListResponse } | null;

/** The newest analyze run of the project whose inputs are these two manifests. */
export function analysisFlow(projectId: string, pristineSha256: string, vacancySha256: string): Flow<Analysis> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const [jobs, ...lists] = replies.map((r) => (r.ok ? r.value : undefined));
    if (!jobs) return { effect: { call: "listJobs", args: [{ projectId }] } };
    const analyses = (jobs as JobListResponse).items.map((j) => j.attempt).filter((a) => a.action === "analyze");
    const next = analyses[lists.length];
    if (next) return { effect: { call: "listArtifacts", args: [next.id] } };
    const found = findFormation(analyses.map((a, i) => ({
      attemptId: a.id, createdAt: a.createdAt, config: (lists[i] as ArtifactListResponse).config as unknown as RunConfig,
    })), pristineSha256, vacancySha256);
    const at = analyses.findIndex((a) => a.id === found);
    return { done: at < 0 ? null : { attempt: analyses[at]!, list: lists[at] as ArtifactListResponse } };
  };
}
