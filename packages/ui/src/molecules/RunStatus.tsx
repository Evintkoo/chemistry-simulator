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
  // The server keeps the last phase and progress of a finished run; neither says anything about it any more.
  const active = ACTIVE.has(p.state);
  const phase = active ? p.phase : null;
  const progress = active ? p.progress : null;
  return (
    <div className="ui-row">
      <Badge tone={TONES[p.state]} text={STATE_WORDS[p.state]} />
      {phase !== null && <span>{phase}</span>}
      {progress !== null && <span className="num">{Math.floor(progress * 100)}%</span>}
      {active && <Progress label="Run progress" value={progress} />}
    </div>
  );
}
