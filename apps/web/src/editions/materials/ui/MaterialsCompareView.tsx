// DS-DM08: the materials part of a comparison, below the shared panel.
import { Fragment } from "react";
import type { ValidityState } from "@bstudio/contracts";
import { Button, Heading, ValidityBadge } from "@bstudio/ui";
import { ScientificChart } from "@bstudio/ui-science";
import type { CompareViewProps } from "../model/compare.ts";
import { summaryLabel } from "../../../features/results/model/summary.ts";
import { ModelLimits } from "./ModelLimits.tsx";
import { Scalar } from "./Scalar.tsx";

export type MaterialsCompareViewProps = CompareViewProps & {
  readonly validity: ValidityState;
  /** The manifest limitations of every compared run. */
  readonly limitations: readonly string[];
  readonly compute: { readonly disabledReason: string | null; readonly busy: boolean; onCompute(): void };
  onExportCsv(attemptId: string, figure: string, csv: string): void;
  onExportPng(attemptId: string, figure: string, png: Blob): void;
};

export function MaterialsCompareView(p: MaterialsCompareViewProps) {
  return (
    <section aria-label="Materials comparison" className="ui-stack">
      <Heading level={2}>Summaries</Heading>
      <ValidityBadge status={p.validity} />
      <table className="ui-table">
        <thead>
          <tr>
            <th scope="col">Quantity</th>
            {p.runs.map((run) => <th key={run} scope="col">{`Run ${run}`}</th>)}
          </tr>
        </thead>
        <tbody>
          {p.summary.map((row) => (
            <tr key={row.name}>
              <th scope="row">{summaryLabel(row.name)}</th>
              {row.values.map((value, i) => (
                <td key={p.runs[i]}>
                  {value === null ? "Not available"
                    : <Scalar name={`${row.name}:${p.runs[i]}`} label={summaryLabel(row.name)} value={value} unit={row.unit} status={p.validity} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <Heading level={2}>Settings that differ</Heading>
      {p.differences.length === 0 ? <p>None.</p> : (
        <table className="ui-table" aria-label="Differences">
          <thead>
            <tr>
              <th scope="col">Setting</th>
              {p.runs.map((run) => <th key={run} scope="col">{`Run ${run}`}</th>)}
            </tr>
          </thead>
          <tbody>
            {p.differences.map((d) => (
              <tr key={d.path}>
                <th scope="row">{d.path}</th>
                {d.values.map((value, i) => <td key={p.runs[i]}>{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Heading level={2}>Radial distribution functions</Heading>
      {p.rdf.kind === "ready" ? p.rdf.tables.map((figure) => (
        <Fragment key={figure.attemptId}>
          {figure.reason === null ? null : <p>{figure.reason}</p>}
          <ScientificChart title={figure.title} table={figure.table} validity={figure.validity} limitations={[]}
            onDownloadCsv={(csv) => p.onExportCsv(figure.attemptId, "rdf", csv)} onDownloadPng={(png) => p.onExportPng(figure.attemptId, "rdf", png)} />
        </Fragment>
      )) : (
        <>
          <p>RDF: not computed.</p>
          <Button variant="secondary" busy={p.compute.busy} disabled={p.compute.disabledReason !== null}
            {...(p.compute.disabledReason === null ? {} : { disabledReason: p.compute.disabledReason })} onPress={p.compute.onCompute}>
            Compute RDF for all runs
          </Button>
        </>
      )}
      <Heading level={2}>Thermodynamics</Heading>
      {p.thermo.map(({ attemptId, table }) => (
        <ScientificChart key={attemptId} title={`Run ${attemptId}`} validity={p.validity} limitations={[]}
          table={{ x: table.x, y: table.y.filter((c) => c.id === "potential" || c.id === "temperature" || c.id === "pressure") }}
          onDownloadCsv={(csv) => p.onExportCsv(attemptId, "thermo", csv)} onDownloadPng={(png) => p.onExportPng(attemptId, "thermo", png)} />
      ))}
      <ModelLimits limitations={p.limitations} />
    </section>
  );
}
