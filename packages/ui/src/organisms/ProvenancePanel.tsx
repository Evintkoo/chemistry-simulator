import type { ProvenancePanelProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { Code } from "../atoms/Code.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { Link } from "../atoms/Link.tsx";
import "./organisms.css";

export function ProvenancePanel(p: ProvenancePanelProps) {
  return (
    <section className="ui-panel" aria-label="Provenance">
      <Heading level={2}>Provenance</Heading>
      <dl className="ui-dl">
        {p.entries.map((e) => (
          <div key={e.label} style={{ display: "contents" }}>
            <dt>{e.label}</dt>
            <dd className="ui-row">
              <Code>{e.value}</Code>
              {e.copyable && (
                <Button variant="ghost" size="sm" onPress={() => void navigator.clipboard.writeText(e.value)}>
                  Copy
                </Button>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="ui-table-wrap" tabIndex={0}>
        <table className="ui-table">
          <caption className="sr-only">Artifacts</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Bytes</th>
              <th scope="col">SHA-256</th>
            </tr>
          </thead>
          <tbody>
            {p.artifacts.map((a) => (
              <tr key={a.href}>
                <td>
                  <Link href={a.href}>{a.name}</Link>
                </td>
                <td className="num">{a.bytes}</td>
                <td>
                  <Code>{a.sha256}</Code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
