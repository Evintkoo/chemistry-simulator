// What the SCF and energy views load, and the "Run again" action.
import type { ArtifactInfo, ArtifactListResponse } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import type { Api, ApiError } from "@bstudio/web-client";
import type { Flow } from "../../../app/flow.ts";
import { scfRowsFromTrace, type ScfRow } from "./scfView.ts";

export type ScfData = { list: ArtifactListResponse; trace: ScfRow[]; orbitalEnergies: Float64Array | null };

export function scfDataFlow(attemptId: string): Flow<ScfData> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const [listed, trace, orbitals] = replies.map((r) => (r as { ok: true; value: unknown }).value);
    if (listed === undefined) return { effect: { call: "listArtifacts", args: [attemptId] } };
    const list = listed as ArtifactListResponse;
    const read = (a: ArtifactInfo) => ({ effect: { call: "rows" as const, args: [a, 0, a.shape?.[0] ?? 0] } });
    const named = (name: string) => list.artifacts.find((a) => a.name === name);
    const traceFile = named("scf_trace.bsar");
    if (!traceFile) return { done: { list, trace: [], orbitalEnergies: null } };
    if (trace === undefined) return read(traceFile);
    const columns = (list.manifest?.summary.trace_columns as string[] | undefined) ?? [];
    const rows = scfRowsFromTrace(columns, trace as Float64Array);
    const orbitalFile = named("orbital_energies.bsar");
    if (!orbitalFile) return { done: { list, trace: rows, orbitalEnergies: null } };
    if (orbitals === undefined) return read(orbitalFile);
    return { done: { list, trace: rows, orbitalEnergies: orbitals as Float64Array } };
  };
}

type Action = {
  run<T>(send: () => Promise<Result<T, ApiError>>, onOk?: (value: T) => void): Promise<void>;
};
type SendOnce = <T>(
  store: Map<string, string>, intent: string, send: (key: string) => Promise<Result<T, ApiError>>,
) => Promise<Result<T, ApiError>>;

export function runIntents(d: {
  api: Api;
  action: Action;
  sendOnce: SendOnce;
  keys: Map<string, string>;
  navigate(o: { to: string }): unknown;
}) {
  return {
    runAgain(projectId: string, recipeId: string) {
      return d.action.run(
        () => d.sendOnce(d.keys, `run:${recipeId}`, (idempotencyKey) => d.api.submitJob(projectId, { recipeId }, { idempotencyKey })),
        (job) => void d.navigate({ to: `/quantum/runs/${job.attempt.id}` }),
      );
    },
  };
}
