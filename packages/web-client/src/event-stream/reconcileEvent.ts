import type { AttemptSnapshot, AttemptState, StreamEvent } from "@bstudio/contracts";

export type ResyncReason = "gap" | "attempt_mismatch" | "after_terminal" | "server";
export type Reconciled =
  | { readonly kind: "next"; readonly snapshot: AttemptSnapshot }
  | { readonly kind: "duplicate" }
  | { readonly kind: "resync"; readonly reason: ResyncReason };

const TERMINAL: ReadonlySet<AttemptState> = new Set(["succeeded", "failed", "cancelled", "interrupted", "nonconverged"]);

export function isTerminal(state: AttemptState): boolean {
  return TERMINAL.has(state);
}

function apply(s: AttemptSnapshot, e: Exclude<StreamEvent, { type: "resync" }>): AttemptSnapshot {
  const next = { ...s, seq: e.seq };
  switch (e.type) {
    case "phase":
      return { ...next, phase: e.phase, state: e.state };
    case "metrics":
      return { ...next, progress: { step: e.step, total: e.total } };
    case "terminal":
      return { ...next, state: e.state, validity: e.validity, errorCode: e.code };
    case "warning":
      return next;
  }
}

export function reconcileEvent(snapshot: AttemptSnapshot, event: StreamEvent): Reconciled {
  if (event.attemptId !== snapshot.id) return { kind: "resync", reason: "attempt_mismatch" };
  if (event.type === "resync") return { kind: "resync", reason: "server" };
  if (event.seq <= snapshot.seq) return { kind: "duplicate" };
  if (isTerminal(snapshot.state)) return { kind: "resync", reason: "after_terminal" };
  if (event.seq !== snapshot.seq + 1) return { kind: "resync", reason: "gap" };
  return { kind: "next", snapshot: apply(snapshot, event) };
}
