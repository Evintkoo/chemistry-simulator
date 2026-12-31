// DS-DM08: the materials part of a comparison, below the shared panel.
import { Fragment } from "react";
import type { ValidityState } from "@bstudio/contracts";
import { Button, Heading, ValidityBadge } from "@bstudio/ui";
import { ScientificChart } from "@bstudio/ui-science";
import type { CompareViewProps } from "../model/compare.ts";
import { ModelLimits } from "./ModelLimits.tsx";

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
      <ValidityBadge status={p.validity} />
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
      <Heading level={2}>Charts</Heading>
      {p.thermo.map(({ id, title, table }) => (
        <ScientificChart key={id} title={title} validity={p.validity} limitations={[]} table={table}
          onDownloadCsv={(csv) => p.onExportCsv(p.runs[0]!, "thermo", csv)} onDownloadPng={(png) => p.onExportPng(p.runs[0]!, "thermo", png)} />
      ))}
      <ModelLimits limitations={p.limitations} />
    </section>
  );
}
