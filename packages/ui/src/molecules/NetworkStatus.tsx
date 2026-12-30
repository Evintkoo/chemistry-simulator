import type { BadgeProps, NetworkStatusProps } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";
import "./molecules.css";

const LOOK: Record<NetworkStatusProps["status"], { word: string; tone: BadgeProps["tone"] }> = {
  live: { word: "Live", tone: "success" },
  polling: { word: "Polling", tone: "info" },
  stale: { word: "Stale", tone: "warning" },
  offline: { word: "Offline", tone: "danger" },
};

export function NetworkStatus(p: NetworkStatusProps) {
  const behind = p.status === "stale" || p.status === "offline";
  const at = behind && p.lastConfirmedAt !== null ? new Date(p.lastConfirmedAt) : null;
  return (
    <span className="ui-row" role="status">
      <Badge tone={LOOK[p.status].tone} text={LOOK[p.status].word} />
      {at !== null && (
        <span className="ui-muted">
          Last confirmed <time dateTime={at.toISOString()}>{at.toLocaleTimeString()}</time>
        </span>
      )}
    </span>
  );
}
