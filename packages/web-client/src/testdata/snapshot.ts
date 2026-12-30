import type { AttemptSnapshot, StreamEvent } from "@bstudio/contracts";

export function snapshot(seq: number, patch: Partial<AttemptSnapshot> = {}): AttemptSnapshot {
  return {
    id: "a1", jobId: "j1", projectId: "p1", projectName: "Argon", recipeId: "r1", edition: "materials", action: "md",
    attemptNo: 1, state: "running", validity: null, errorCode: null, seq, progress: null, phase: null,
    createdAt: "2026-12-30T00:00:00Z", startedAt: "2026-12-30T00:00:01Z", finishedAt: null, resumeOf: null, studyId: null, live: false,
    ...patch,
  };
}

const at = "2026-12-30T00:00:02Z";
export const base = (seq: number) => ({ seq, attemptId: "a1", at });
export const phase = (seq: number): StreamEvent => ({ ...base(seq), type: "phase", phase: "sampling", state: "running" });
export const metrics = (seq: number, total: number | null = 100): StreamEvent =>
  ({ ...base(seq), type: "metrics", step: seq, total, values: { e: seq } });
export const warning = (seq: number): StreamEvent => ({ ...base(seq), type: "warning", code: "drift" });
export const terminal = (seq: number): StreamEvent =>
  ({ ...base(seq), type: "terminal", state: "succeeded", validity: "accepted", code: null });
export const resync = (seq: number): StreamEvent => ({ ...base(seq), type: "resync" });
