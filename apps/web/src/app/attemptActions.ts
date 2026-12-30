import { LIVE_DEFAULT_SPEED, type AttemptSnapshot, type AttemptState } from "@bstudio/contracts";

const CANCELLABLE: readonly AttemptState[] = ["queued", "starting", "running"];
const TERMINAL: readonly AttemptState[] = ["succeeded", "failed", "cancelled", "interrupted", "nonconverged"];

export function allowedActions(state: AttemptState): { cancel: boolean; retry: boolean } {
  // A succeeded run is not retried but run again, which is a new job.
  return { cancel: CANCELLABLE.includes(state), retry: TERMINAL.includes(state) && state !== "succeeded" };
}

export function canResume(a: AttemptSnapshot): boolean {
  return a.edition === "materials" && (a.action === "md" || a.action === "mc") && a.state === "cancelled";
}

/** Whether a retry or resume is watched: a run a person looks after, with something to show. */
export function rerunLive(a: Pick<AttemptSnapshot, "action" | "studyId">): boolean {
  return a.studyId === null && Object.hasOwn(LIVE_DEFAULT_SPEED, a.action);
}
