import type { ReferencePanelProps } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";
import { Button } from "../atoms/Button.tsx";
import { Code } from "../atoms/Code.tsx";
import { Link } from "../atoms/Link.tsx";
import "./organisms.css";

type Entry = ReferencePanelProps["entries"][number];

function Status({ entry }: { readonly entry: Entry }) {
  if (!entry.current) return <Badge tone="warning" text="Not run for this worker" />;
  if (entry.status === "pass") return <Badge tone="success" text="Passed" />;
  if (entry.status === "fail") return <Badge tone="danger" text="Failed" />;
  return <Badge tone="neutral" text="Not run" />;
}

export function ReferencePanel(p: ReferencePanelProps) {
  return (
    <section className="ui-panel" aria-label="Reference checks">
      <div className="ui-row">
        <Button variant="secondary" onPress={p.onStartTutorial}>
          Start tutorial
        </Button>
        {p.replay !== null && <Link href={p.replay.href}>{p.replay.label}</Link>}
      </div>
      <div className="ui-table-wrap" tabIndex={0}>
        <table className="ui-table ui-reference" role="table">
          <caption className="sr-only">Reference checks</caption>
          <thead role="rowgroup">
            <tr role="row">
              {["Gate", "Dataset", "Status", "Measured", "Tolerance", "Source"].map((h) => (
                <th key={h} scope="col" role="columnheader">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {p.entries.map((e) => (
              <tr key={`${e.gate} ${e.datasetVersion} ${e.inputSha256}`}>
                <td role="cell">{e.gate}</td>
                <td role="cell">{e.datasetVersion}</td>
                <td role="cell">
                  <Status entry={e} />
                </td>
                <td className="num" role="cell" data-label="Measured">{e.current && e.measured !== null ? e.measured : "—"}</td>
                <td className="num" role="cell" data-label="Tolerance">{e.tolerance}</td>
                <td role="cell">
                  {e.citation}{" "}
                  <span title={e.inputSha256}>
                    <Code>{e.inputSha256}</Code>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
