// The SCF view of a run: the live iterations, then the stored trace.
import type { AttemptSnapshot, AttemptState } from "@bstudio/contracts";
import { Heading, Spinner, ValidityBadge } from "@bstudio/ui";
import { ResultsTable, ScientificChart } from "@bstudio/ui-science";
import type { ClientLog } from "@bstudio/web-client";
import { download, figureName } from "../../../app/editionKit.ts";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { RouteError } from "../../../app/errors.tsx";
import type { FlowState } from "../../../app/useFlow.ts";
import { validityOf } from "../../../features/results/model/viewModels.ts";
import { limits, uncovered } from "../content.ts";
import type { ScfData } from "../model/scfPage.ts";
import { logPoints, scfRowsFromSeries, traceTable } from "../model/scfView.ts";
import { SCFMonitor } from "./SCFMonitor.tsx";

export type ScfRunViewProps = {
  readonly run: AttemptSnapshot;
  readonly live: LiveRun;
  readonly data: FlowState<ScfData>;
  readonly log: ClientLog;
};

export const isFinished = (state: AttemptState): boolean =>
  ["succeeded", "failed", "cancelled", "interrupted", "nonconverged"].includes(state);

/** Saves a figure under a name made of the attempt id, never of a project name. */
export function saveFigure(log: ClientLog, attemptId: string, figure: string, ext: "csv" | "png", data: Blob | string): void {
  download(typeof data === "string" ? new Blob([data], { type: "text/csv" }) : data, figureName(attemptId, figure, ext));
  log.debug("client_figure_exported", { code: ext, route: "/quantum/runs/:aid" });
}

export function ScfRunView({ run, live, data, log }: ScfRunViewProps) {
  const finished = isFinished(run.state);
  const validity = validityOf(run);
  const maxIterations = data.state === "ready"
    ? ((data.value.list.config.scf as { max_iterations?: number } | undefined)?.max_iterations ?? null)
    : null;
  const trace = data.state === "ready" ? data.value.trace : [];
  const limitations = data.state === "ready" ? uncovered(data.value.list.manifest?.limitations ?? []) : [];
  const residual = logPoints(trace.map((r) => r.residual));
  return (
    <>
      <Heading level={2}>SCF</Heading>
      {data.state === "error" && <RouteError error={data.error} />}
      {!finished && (
        <SCFMonitor state={run.state} running maxIterations={maxIterations} rows={scfRowsFromSeries(live.series)} />
      )}
      {finished && data.state === "loading" && <Spinner label="Loading" />}
      {finished && data.state === "ready" && (
        <>
          <ValidityBadge status={validity} />
          <p>
            State: {run.state}.
            {maxIterations === null ? "" : ` ${trace.length} iterations of at most ${maxIterations}.`}
          </p>
          {trace.length === 0 ? <p>No SCF trace was stored for this run.</p> : (
            <>
              <ResultsTable caption="SCF trace" table={traceTable(trace)} validity={validity}
                onDownloadCsv={(csv) => saveFigure(log, run.id, "scf-trace", "csv", csv)} />
              {residual.dropped > 0 && <p>{residual.dropped} residuals are not positive and are not drawn.</p>}
              <ScientificChart title="log10(residual)" validity={validity} limitations={limitations}
                table={{
                  x: { id: "iter", label: "iteration", unit: "1", values: trace.map((r) => r.iter) },
                  y: [{ id: "log10_residual", label: "log10(residual)", unit: "1", values: residual.values }],
                }}
                onDownloadCsv={(csv) => saveFigure(log, run.id, "scf-residual", "csv", csv)}
                onDownloadPng={(png) => saveFigure(log, run.id, "scf-trace", "png", png)} />
            </>
          )}
        </>
      )}
      <section aria-label="Model limits">
        <h3>Model limits</h3>
        <ul>{limits.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
    </>
  );
}
