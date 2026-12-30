// An action made of several dependent calls is a pure function from the replies so far to the next call (W21).
// Only `perform` talks to the server.
import type { ArtifactInfo } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import type { ReadErrorCode, createArtifactClient } from "@bstudio/ui-science";
import type { Api, ApiError } from "@bstudio/web-client";

export type ApiCall = Exclude<keyof Api, "log" | "eventsUrl" | "artifactDataUrl" | "exportDownloadUrl">;
export type Effect = { call: ApiCall | "rows"; args: readonly unknown[] };
export type Reply = Result<unknown, ApiError>;
export type Flow<T> = (replies: readonly Reply[]) => { effect: Effect } | { done: T } | { error: ApiError };
type ArtifactClient = ReturnType<typeof createArtifactClient>;

// Arguments before the trailing { idempotencyKey, ifMatch, signal } of each Api method.
const ARITY: Record<ApiCall, number> = {
  capabilities: 0, listProjects: 1, createProject: 1, getProject: 1, updateProject: 2, deleteProject: 1, restoreProject: 1,
  getDraft: 1, putDraft: 2, importStructure: 2, createStructure: 2, getStructure: 1, validateRecipe: 2, createRecipe: 2,
  submitJob: 2, listJobs: 1, getAttempt: 1, cancelAttempt: 1, retryAttempt: 1, resumeAttempt: 1, listArtifacts: 1,
  createComparison: 1, getComparison: 1, createStudy: 1, getStudy: 1, createExport: 1, getExport: 1, getPreferences: 0,
  updatePreferences: 1, exportDiagnostics: 1, healthLive: 0, healthReady: 0,
};

const localError = (code: ApiError["code"], message: string): ApiError =>
  ({ code, status: null, traceId: null, message, recoverable: true, issues: [] });

export async function perform(api: Api, client: ArtifactClient | null, e: Effect, signal?: AbortSignal): Promise<Reply> {
  if (e.call === "rows") {
    if (!client) return err(localError("unavailable", "no artifact reader here"));
    const [artifact, offset, count] = e.args as [ArtifactInfo, number, number];
    const r = await client.rows(artifact, offset, count, signal ?? new AbortController().signal);
    return r.ok ? ok(r.value) : err(localError(r.error === "integrity" ? "integrity" : "unavailable", r.error));
  }
  const n = ARITY[e.call];
  const args = Array.from({ length: n }, (_, i) => e.args[i]);
  const options = { ...(e.args[n] as object | undefined), ...(signal ? { signal } : {}) };
  const method = api[e.call] as (...a: unknown[]) => Promise<Reply>;
  return method(...args, options);
}

export async function runFlow<T>(run: (e: Effect) => Promise<Reply>, flow: Flow<T>): Promise<Result<T, ApiError>> {
  const replies: Reply[] = [];
  for (;;) {
    const step = flow(replies);
    if ("done" in step) return ok(step.done);
    if ("error" in step) return err(step.error);
    replies.push(await run(step.effect));
  }
}
