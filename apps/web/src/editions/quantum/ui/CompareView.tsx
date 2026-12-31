import { DomainInspector, Heading, Spinner, ValidityBadge, formatNumber, useNumberFormat } from "@bstudio/ui";
import { RouteError } from "../../../app/errors.tsx";
import { interpretation, limits, uncovered } from "../content.ts";
import type { CompareData } from "../model/comparePage.ts";
import type { ViewState } from "../model/result.ts";

export type CompareViewProps = { readonly data: ViewState<CompareData>; readonly names: readonly string[]; onReload(): void };

function Comparison({ data, names }: { readonly data: CompareData; readonly names: readonly string[] }) {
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
            {data.rows.map((r, i) => (
              <tr key={r.attemptId} data-run={r.attemptId}>
                <th scope="row">{names[i]}</th>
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
      {p.data.state === "ready" && <Comparison data={p.data.value} names={p.names} />}
    </div>
  );
}
