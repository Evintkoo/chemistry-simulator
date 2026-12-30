import type { BadgeProps, ValidityBadgeProps, ValidityState } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";

export const VALIDITY_WORDS: Record<ValidityState, string> = {
  accepted: "Accepted",
  partial: "Partial",
  invalid: "Invalid",
  nonconverged: "Not converged",
  unavailable: "Not available",
};

const TONES: Record<ValidityState, BadgeProps["tone"]> = {
  accepted: "success",
  partial: "warning",
  invalid: "danger",
  nonconverged: "warning",
  unavailable: "neutral",
};

// The icon differs per state so that color is never the only signal.
const ICONS: Record<ValidityState, string> = { accepted: "✓", partial: "◐", invalid: "✕", nonconverged: "≁", unavailable: "–" };

export function ValidityBadge(p: ValidityBadgeProps) {
  return <Badge tone={TONES[p.status]} text={VALIDITY_WORDS[p.status]} icon={ICONS[p.status]} />;
}
