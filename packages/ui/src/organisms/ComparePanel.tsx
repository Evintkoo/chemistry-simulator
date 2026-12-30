import type { ComparePanelProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { Code } from "../atoms/Code.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { ValidityBadge } from "../molecules/ValidityBadge.tsx";
import "./organisms.css";

/** Results are shown only for a compatible comparison. */
export function ComparePanel(p: ComparePanelProps) {
  const selected = p.candidates.filter((c) => c.selected).length;
  return (
    <section className="ui-panel" aria-label="Comparison">
      <ul className="ui-plain" aria-label="Runs">
        {p.candidates.map((c) => (
          <li key={c.id} className="ui-row">
            <label className="ui-check">
              <input type="checkbox" checked={c.selected} onChange={() => p.onToggle(c.id)} />
              {c.label}
            </label>
            {c.validity !== "accepted" && <ValidityBadge status={c.validity} />}
          </li>
        ))}
      </ul>
      <div className="ui-row">
        <Button variant="primary" disabled={selected < 2} disabledReason="Select at least two runs" onPress={p.onCompare}>
          Compare
        </Button>
      </div>
      {p.incompatible.length > 0 ? (
        <div className="ui-card ui-notice ui-stack" role="alert">
          <Heading level={2}>These runs cannot be compared</Heading>
          <ul className="ui-num-list">
            {p.incompatible.map((r, i) => (
              <li key={i}>
                <Code>{r.code}</Code> {r.message}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        p.children
      )}
    </section>
  );
}
