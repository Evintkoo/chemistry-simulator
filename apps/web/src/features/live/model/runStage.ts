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

export type Verdict = { readonly validity: ValidityState; readonly title: string; readonly next: string; readonly code?: string };

const verdict = (validity: ValidityState, title: string, next: string): Verdict => ({ validity, title, next });

const REASONS: Record<string, string> = {
  resource_limit: "it needed more memory or time than allowed",
  worker_crashed: "the calculation stopped unexpectedly",
  integrity: "a stored file did not match what was written",
  unsupported: "this setup is not supported",
  scientific_validation: "this setup cannot be calculated",
};

export function verdictOf(state: AttemptState, validity: Validity | null, errorCode: string | null, action = "md"): Verdict {
  if (state === "failed") {
    const reason = REASONS[errorCode ?? ""] ?? "something went wrong while calculating";
    return { ...verdict("unavailable", `The run failed: ${reason}`, ""), code: errorCode ?? "unknown" };
  }
  if (state === "interrupted") return verdict("unavailable", "Stopped early", "Continue carries on from the last checkpoint.");
  if (state === "nonconverged") {
    return action === "scf" || action === "field"
      ? verdict("nonconverged", "The electrons did not settle", "Try more iterations or damping.")
      : verdict("nonconverged", "The atoms did not settle", "Try more steps or a looser tolerance.");
  }
  if (state === "cancelled") return verdict(validity ?? "unavailable", "Stopped early", "Only what was stored before the stop is shown.");
  if (state !== "succeeded" || validity === null) return verdict("unavailable", "No verdict until the run ends", "The live preview is not a result.");
  if (validity === "accepted") return verdict("accepted", "Passed every check", "");
  return verdict(validity, validity === "invalid" ? "Do not use" : "Use with care", "The warnings of this run say why.");
}
