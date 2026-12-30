import type { SettingsPanelProps } from "@bstudio/contracts";
import { Heading } from "../atoms/Heading.tsx";
import "./organisms.css";

const SLOTS = [
  ["preferences", "Preferences"],
  ["storage", "Storage"],
  ["retention", "Retention"],
  ["diagnostics", "Diagnostics"],
] as const;

export function SettingsPanel(p: SettingsPanelProps) {
  return (
    <div className="ui-panel">
      {SLOTS.map(([slot, title]) => (
        <section key={slot} className="ui-card ui-stack" aria-label={title}>
          <Heading level={2}>{title}</Heading>
          {p[slot]}
        </section>
      ))}
    </div>
  );
}
