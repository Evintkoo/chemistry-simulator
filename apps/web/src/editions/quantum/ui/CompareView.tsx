import { DomainInspector, Heading, Spinner, ValidityBadge, formatNumber, useNumberFormat } from "@bstudio/ui";
import { RouteError } from "../../../app/errors.tsx";
import { interpretation, limits, uncovered } from "../content.ts";
import type { CompareData } from "../model/comparePage.ts";
import type { ViewState } from "../model/result.ts";

export type CompareViewProps = { readonly data: ViewState<CompareData>; onReload(): void };

function Comparison({ data }: { readonly data: CompareData }) {
  const format = useNumberFormat();
  return (
    <>
      {data.modelsDiffer && <Heading level={3}>Different models: not a numerical error</Heading>}
      <div className="ui-table-wrap" tabIndex={0}>
        <table className="ui-table">
          <caption>Total energies and their models</caption>
          <thead>
            <tr>
              {["Run", "Method", "Basis", "Basis version", "E_total (hartree)", "Validity"].map((h) => <th key={h} scope="col">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.attemptId} data-run={r.attemptId}>
                <th scope="row">{r.attemptId}</th>
                <td>{r.method.toUpperCase()}</td>
                <td>{r.basis}</td>
                <td>{r.basisVersion}</td>
                <td>
                  {r.eTotal === null ? "—" : (
                    <><span data-value={String(r.eTotal)} data-unit={r.units}>{formatNumber(r.eTotal, { format })}</span> {r.units}</>
                  )}
                </td>
                {/* The server compares accepted runs only. */}
                <td><ValidityBadge status={r.eTotal === null ? "unavailable" : "accepted"} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.differences.length > 0 && (
        <div className="ui-table-wrap" tabIndex={0}>
          <table className="ui-table">
            <caption>Model differences</caption>
            <thead>
              <tr>
                <th scope="col">Setting</th>
                <th scope="col">Values</th>
              </tr>
            </thead>
            <tbody>
              {data.differences.map((d) => (
                <tr key={d.path}>
                  <th scope="row">{d.path}</th>
                  <td>{d.values.map((v, i) => `${data.rows[i]!.attemptId}: ${JSON.stringify(v)}`).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <DomainInspector title="Model" limits={[...limits, ...uncovered(data.limitations)]}
        sections={[{ id: "model", title: "How to read this", rows: interpretation.map((text, i) => ({ label: `Note ${i + 1}`, value: text })) }]} />
    </>
  );
}

export function CompareView(p: CompareViewProps) {
  return (
    <div className="ui-stack">
      <Heading level={2}>Comparison</Heading>
      {p.data.state === "loading" && <Spinner label="Loading" />}
      {p.data.state === "error" && <RouteError error={p.data.error} onRetry={p.onReload} />}
      {p.data.state === "ready" && <Comparison data={p.data.value} />}
    </div>
  );
}
