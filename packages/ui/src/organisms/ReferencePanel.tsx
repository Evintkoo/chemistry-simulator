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
  // A row measured with another engine counts as not run, whatever it says.
  const passed = p.entries.filter((e) => e.current && e.status === "pass").length;
  const failed = p.entries.filter((e) => e.current && e.status === "fail").length;
  const all = passed === p.entries.length;
  const answer = all ? `All ${passed} checks pass for the engine that is running.`
    : `Of ${p.entries.length} checks: ${passed} passed, ${failed} failed, ${p.entries.length - passed - failed} not run.`;
  return (
    <section className="ui-panel" aria-label="Reference checks">
      {p.entries.length > 0 && <p><strong>{answer}</strong> Each check compares the engine with an outside source.</p>}
      <div className="ui-row">
        <Button variant="secondary" onPress={p.onStartTutorial}>
          Start tutorial
        </Button>
        {p.replay !== null && <Link href={p.replay.href}>{p.replay.label}</Link>}
      </div>
      <details open={!all}>
        <summary>All checks</summary>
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
      </details>
    </section>
  );
}
