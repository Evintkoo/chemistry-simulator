import type { AttemptState, BadgeProps, ValidityState } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";
import { VALIDITY_WORDS } from "./ValidityBadge.tsx";

export type StatusChipProps = {
  readonly state: AttemptState;
  /** Set once a result is stored; it then decides what the chip says. */
  readonly validity?: ValidityState | null;
};

type Look = { readonly word: string; readonly tone: BadgeProps["tone"]; readonly icon: string };

const STATES: Record<AttemptState, Look> = {
  queued: { word: "Queued", tone: "neutral", icon: "…" },
  starting: { word: "Starting", tone: "info", icon: "●" },
  running: { word: "Running", tone: "info", icon: "●" },
  cancelling: { word: "Stopping", tone: "warning", icon: "■" },
  finalizing: { word: "Storing", tone: "info", icon: "●" },
  succeeded: { word: "Finished", tone: "neutral", icon: "✓" },
  failed: { word: "Failed", tone: "danger", icon: "✕" },
  cancelled: { word: "Stopped", tone: "neutral", icon: "■" },
  interrupted: { word: "Stopped early", tone: "warning", icon: "■" },
  nonconverged: { word: "Not converged", tone: "warning", icon: "≁" },
};

const VERDICTS: Record<ValidityState, Omit<Look, "word">> = {
  accepted: { tone: "success", icon: "✓" },
  partial: { tone: "warning", icon: "◐" },
  invalid: { tone: "danger", icon: "✕" },
  nonconverged: { tone: "warning", icon: "≁" },
  unavailable: { tone: "neutral", icon: "–" },
};

/** The word a run is described with: its verdict once stored, otherwise its state. */
export function statusWord(state: AttemptState, validity?: ValidityState | null): string {
  return validity ? VALIDITY_WORDS[validity] : STATES[state].word;
}

/** One chip per run, with an icon and a word so that colour is never the only signal. */
export function StatusChip(p: StatusChipProps) {
  const look = p.validity ? VERDICTS[p.validity] : STATES[p.state];
  return <Badge tone={look.tone} icon={look.icon} text={statusWord(p.state, p.validity)} />;
}
