// The calls behind "Compute RDF" and "Compute MSD", and the read of a finished analysis.
import type { ArtifactListResponse, AttemptSnapshot, ProjectDetail, RecipeRevision, JobResponse, RunConfig, SeriesTable } from "@bstudio/contracts";
import type { ApiError } from "@bstudio/web-client";
import type { Flow, Reply } from "../../../app/flow.ts";
import { analysisDefinition } from "../model/analysis.ts";
import { analyzeInput } from "../model/recipes.ts";
import { thermoTable } from "../model/thermo.ts";

export type AnalysisKind = "rdf" | "msd";
export type Analysis = { readonly table: SeriesTable | null; readonly list: ArtifactListResponse };

const missing = (message: string): ApiError =>
  ({ code: "not_found", status: null, traceId: null, message, recoverable: false, issues: [] });

const firstError = (replies: readonly Reply[]) => {
  const failed = replies.find((r) => !r.ok);
  return failed && !failed.ok ? failed.error : null;
};

// Read only after `firstError` has found none.
const value = <T>(reply: Reply): T => (reply as { value: unknown }).value as T;

/** Project (for the structure of the run's recipe), analyze recipe, job; done with the new attempt id. */
export function computeFlow(run: AttemptSnapshot, source: ArtifactListResponse, kind: AnalysisKind, idempotencyKey: string): Flow<string> {
  const summary = source.manifest?.summary as Record<string, { value: number }>;
  const frames = source.artifacts.find((a) => a.name === "positions.bsar")?.shape?.[0] ?? 0;
  const definition = analysisDefinition(kind, [summary.cell_x!.value, summary.cell_y!.value, summary.cell_z!.value], frames);
  return (replies) => {
    const error = firstError(replies);
    if (error) return { error };
    const [project, recipe, job] = replies;
    if (!project) return { effect: { call: "getProject", args: [run.projectId] } };
    const structureId = value<ProjectDetail>(project).recipes.find((r) => r.id === run.recipeId)?.structureId;
    if (structureId === undefined) return { error: missing("the recipe of this run is not in the project") };
    if (!recipe) {
      const input = analyzeInput(source.config as unknown as RunConfig, structureId, definition, [{ name: "run", attemptId: run.id }]);
      return { effect: { call: "createRecipe", args: [run.projectId, input] } };
    }
    if (!job) {
      return { effect: { call: "submitJob", args: [run.projectId, { recipeId: value<RecipeRevision>(recipe).id }, { idempotencyKey }] } };
    }
    return { done: value<JobResponse>(job).attempt.id };
  };
}

/** The rows of rdf.bsar or msd.bsar of a finished analysis; no table when it stored none. */
export function analysisFlow(attemptId: string, kind: AnalysisKind): Flow<Analysis> {
  return (replies) => {
    const error = firstError(replies);
    if (error) return { error };
    const [first, rows] = replies;
    if (!first) return { effect: { call: "listArtifacts", args: [attemptId] } };
    const list = value<ArtifactListResponse>(first);
    const artifact = list.artifacts.find((a) => a.name === `${kind}.bsar`);
    if (!artifact) return { done: { table: null, list } };
    if (!rows) return { effect: { call: "rows", args: [artifact, 0, artifact.shape![0]] } };
    const columns = kind === "msd" ? ["lag_time", "msd"] : ["r", "g", "g_stderr"].slice(0, artifact.shape![1]);
    return { done: { table: thermoTable(columns, value<Float64Array>(rows)), list } };
  };
}
