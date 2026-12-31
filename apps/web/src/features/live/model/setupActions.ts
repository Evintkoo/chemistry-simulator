// What the setup beside a stage offers, by the state of the run on screen (section 3.3).
import type { AttemptState } from "@bstudio/contracts";

export type SetupAction = "again" | "changes" | "stop" | "update" | "after" | "keep";

export function setupActions(state: AttemptState, changed: boolean): { primary: SetupAction | null; secondary: SetupAction | null } {
  if (state === "queued") return changed ? { primary: "update", secondary: "keep" } : { primary: null, secondary: null };
  if (state === "starting" || state === "running") {
    return changed ? { primary: "stop", secondary: "after" } : { primary: null, secondary: null };
  }
  // A run that is stopping or storing cannot be stopped again; a new one simply waits its turn.
  const ending = state === "cancelling" || state === "finalizing";
  return { primary: changed ? "changes" : ending ? null : "again", secondary: null };
}
