import type { BadgeProps } from "@bstudio/contracts";
import "./atoms.css";

export function Badge(p: BadgeProps) {
  return (
    <span className="ui-badge" data-tone={p.tone}>
      {p.icon !== undefined && <span aria-hidden="true">{p.icon}</span>}
      {p.text}
    </span>
  );
}
