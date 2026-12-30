import type { DiagnosticsPanelProps } from "@bstudio/contracts";
import { Code } from "../atoms/Code.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { Text } from "../atoms/Text.tsx";
import "./organisms.css";

export function DiagnosticsPanel(p: DiagnosticsPanelProps) {
  return (
    <section className="ui-panel" aria-label="Diagnostics">
      <Heading level={2}>Diagnostics</Heading>
      {p.errorCode !== null && (
        <Text>
          Error <Code>{p.errorCode}</Code>
        </Text>
      )}
      {p.warnings.length === 0 ? (
        <Text muted>No warnings</Text>
      ) : (
        <ul className="ui-plain" aria-label="Warnings">
          {p.warnings.map((w, i) => (
            <li key={i}>
              <Code>{w.code}</Code> {w.message}
            </li>
          ))}
        </ul>
      )}
      {p.limitations.length > 0 && (
        <>
          <Heading level={3}>Limitations</Heading>
          <ul className="ui-num-list">
            {p.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
