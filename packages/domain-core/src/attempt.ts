// The attempt state machine (program contract C4, transitions of MAT B06).
import type { AttemptState, Validity } from "@bstudio/contracts";
import { err, ok } from "./base/index.ts";
import type { DomainError, Result } from "./base/index.ts";

export type AttemptInput =
  | "claim" | "started" | "cancel" | "worker_succeeded" | "worker_nonconverged" | "worker_failed"
  | "worker_cancelled" | "worker_interrupted" | "committed" | "commit_failed" | "restart";

// Once a cancel is accepted, every way the worker can end is a cancel: it never ends `succeeded`.
const CANCELLING: Partial<Record<AttemptInput, AttemptState>> = {
  cancel: "cancelling", restart: "cancelled", worker_succeeded: "cancelled", worker_nonconverged: "cancelled",
  worker_failed: "cancelled", worker_cancelled: "cancelled", worker_interrupted: "cancelled",
};

const TRANSITIONS: Record<AttemptState, Partial<Record<AttemptInput, AttemptState>>> = {
  queued: { claim: "starting", cancel: "cancelled" },
  starting: { started: "running", cancel: "starting", worker_failed: "failed", restart: "interrupted" },
  running: {
    cancel: "cancelling", worker_succeeded: "finalizing", worker_nonconverged: "nonconverged",
    worker_failed: "failed", worker_interrupted: "interrupted", restart: "interrupted",
  },
  cancelling: CANCELLING,
  finalizing: { committed: "succeeded", commit_failed: "failed", restart: "interrupted" },
  succeeded: {},
  failed: {},
  cancelled: {},
  interrupted: {},
  nonconverged: {},
};

export function reduceAttempt(state: AttemptState, input: AttemptInput): Result<AttemptState, DomainError> {
  const next = TRANSITIONS[state][input];
  return next === undefined ? err({ code: "conflict", message: `an attempt in state ${state} does not accept ${input}` }) : ok(next);
}

export function isTerminal(state: AttemptState): boolean {
  return Object.keys(TRANSITIONS[state]).length === 0;
}

const RANK: Record<Validity, number> = { accepted: 2, partial: 1, invalid: 0 };

export function lowerValidity(a: Validity, b: Validity): Validity {
  return RANK[a] <= RANK[b] ? a : b;
}
