import type { DomainInspectorProps } from "@bstudio/contracts";
import { Heading } from "../atoms/Heading.tsx";
import "./organisms.css";

export function DomainInspector(p: DomainInspectorProps) {
  return (
    <section className="ui-panel" aria-label={p.title}>
      <Heading level={2}>{p.title}</Heading>
      {p.sections.map((s) => (
        <div key={s.id} className="ui-stack">
          <Heading level={3}>{s.title}</Heading>
          <dl className="ui-dl">
            {s.rows.map((r) => (
              <div key={r.label} style={{ display: "contents" }}>
                <dt>{r.label}</dt>
                <dd className="num">
                  {r.value}
                  {r.unit ? ` ${r.unit}` : ""}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <Heading level={3}>Limits</Heading>
      <ul className="ui-num-list">
        {p.limits.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  );
}
