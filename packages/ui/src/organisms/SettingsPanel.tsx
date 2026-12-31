import type { SettingsPanelProps } from "@bstudio/contracts";
import { Heading } from "../atoms/Heading.tsx";
import "./organisms.css";

const SLOTS = [
  ["preferences", "Appearance"],
  ["storage", "Storage"],
  ["retention", "Deleted simulations"],
  ["diagnostics", "Diagnostics"],
] as const;

export function SettingsPanel(p: SettingsPanelProps) {
  return (
    <div className="ui-panel">
      {SLOTS.map(([slot, title]) => (
        <section key={slot} className="ui-settings-section ui-stack" aria-label={title}>
          <Heading level={2}>{title}</Heading>
          {p[slot]}
        </section>
      ))}
    </div>
  );
}
