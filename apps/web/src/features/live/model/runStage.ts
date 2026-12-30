// What the run page's one stage is showing, and what to say about the result. Pure.
import type { AttemptState, Validity, ValidityState } from "@bstudio/contracts";

export type StagePhase = "queued" | "starting" | "working" | "live" | "paused" | "ending" | "replay" | "failed";
export type StageInput = {
  readonly state: AttemptState; readonly framesSeen: number; readonly paused: boolean;
  /** Whether the run has a live picture; null or absent until the server says. */
  readonly pictured?: boolean | null;
};

export function stagePhase({ state, framesSeen, paused, pictured }: StageInput): StagePhase {
  switch (state) {
    case "queued": return "queued";
    case "starting": return "starting";
    case "running":
      if (pictured === false) return "working";
      return framesSeen === 0 ? "starting" : paused ? "paused" : "live";
    case "cancelling":
    case "finalizing": return "ending";
    case "failed":
    case "interrupted": return "failed";
    case "succeeded":
    case "nonconverged":
    case "cancelled": return "replay";
  }
}

/** A run watched for less than this was over before anyone saw it move. */
const WORTH_WATCHING_MS = 3000;

export function replayStartsItself(seen: { readonly firstFrameAt: number | null; readonly lastFrameAt: number | null }): boolean {
  if (seen.firstFrameAt === null || seen.lastFrameAt === null) return true;
  return seen.lastFrameAt - seen.firstFrameAt < WORTH_WATCHING_MS;
}

export type Verdict = { readonly validity: ValidityState; readonly title: string; readonly next: string };

const verdict = (validity: ValidityState, title: string, next: string): Verdict => ({ validity, title, next });

export function verdictOf(state: AttemptState, validity: Validity | null, errorCode: string | null): Verdict {
  if (state === "failed") {
    return verdict("unavailable", "The run failed", `Error ${errorCode ?? "unknown"}. See Details, then run it again.`);
  }
  if (state === "interrupted") return verdict("unavailable", "Interrupted", "Resume it to carry on from its last checkpoint.");
  if (state === "nonconverged") {
    return verdict("nonconverged", "Did not converge", "The numbers are not a result. Allow more steps or loosen a tolerance, then run again.");
  }
  if (state === "cancelled") return verdict(validity ?? "unavailable", "Stopped early", "Only what was stored before the stop is shown.");
  if (state !== "succeeded" || validity === null) return verdict("unavailable", "No verdict until the run ends", "The live preview is not a result.");
  if (validity === "accepted") return verdict("accepted", "Passed every check", "You can compare it, export it or analyse it.");
  return verdict(validity, validity === "invalid" ? "Do not use" : "Use with care", "See Details for the warnings of this run.");
}
