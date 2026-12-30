import type { AttemptState, BadgeProps, RunStatusProps } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";
import { Progress } from "../atoms/Progress.tsx";
import "./molecules.css";

export const STATE_WORDS: Record<AttemptState, string> = {
  queued: "Queued",
  starting: "Starting",
  running: "Running",
  cancelling: "Cancelling",
  finalizing: "Finalizing",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
  nonconverged: "Not converged",
};

const TONES: Record<AttemptState, BadgeProps["tone"]> = {
  queued: "neutral",
  starting: "info",
  running: "info",
  cancelling: "warning",
  finalizing: "info",
  succeeded: "success",
  failed: "danger",
  cancelled: "neutral",
  interrupted: "warning",
  nonconverged: "warning",
};

const ACTIVE: ReadonlySet<AttemptState> = new Set(["queued", "starting", "running", "cancelling", "finalizing"]);

export function RunStatus(p: RunStatusProps) {
  return (
    <div className="ui-row">
      <Badge tone={TONES[p.state]} text={STATE_WORDS[p.state]} />
      {p.phase !== null && <span>{p.phase}</span>}
      {p.progress !== null && <span className="num">{Math.floor(p.progress * 100)}%</span>}
      {(p.progress !== null || ACTIVE.has(p.state)) && <Progress label="Run progress" value={p.progress} />}
    </div>
  );
}
