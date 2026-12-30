import type { AttemptSnapshot, AttemptState } from "@bstudio/contracts";

const CANCELLABLE: readonly AttemptState[] = ["queued", "starting", "running"];
const TERMINAL: readonly AttemptState[] = ["succeeded", "failed", "cancelled", "interrupted", "nonconverged"];

export function allowedActions(state: AttemptState): { cancel: boolean; retry: boolean } {
  return { cancel: CANCELLABLE.includes(state), retry: TERMINAL.includes(state) };
}

export function canResume(a: AttemptSnapshot): boolean {
  return a.edition === "materials" && (a.action === "md" || a.action === "mc") && a.state === "cancelled";
}
