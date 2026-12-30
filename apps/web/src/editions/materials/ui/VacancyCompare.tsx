import type { ReactNode } from "react";
import type { SeriesTable, ValidityState } from "@bstudio/contracts";
import { Button, EmptyState, ValidityBadge } from "@bstudio/ui";
import { ResultsTable, ScientificChart } from "@bstudio/ui-science";
import { worstValidity } from "../../../features/results/model/viewModels.ts";
import { limits } from "../content.ts";
import { FORMATION_KEY, type Displacement } from "../model/vacancy.ts";
import { unitLabel } from "../model/units.ts";
import { Scalar } from "./Scalar.tsx";
import "./vacancy.css";

export type RelaxViewModel = {
  readonly title: string;
  readonly attemptId: string;
  readonly validity: ValidityState;
  readonly limitations: readonly string[];
  readonly trace: SeriesTable | null;
  readonly geometry: SeriesTable | null;
  /** The final geometry drawn; the pages build it, as it needs the viewport. */
  readonly viewport: ReactNode;
};

export type Exports = { onCsv(attemptId: string, figure: string, csv: string): void; onPng(attemptId: string, figure: string, png: Blob): void };

/** Trace and final geometry of one relaxation. */
export function RelaxResult({ run, onCsv, onPng, folded = false }: {
  readonly run: RelaxViewModel;
  /** The picture first, the trace and tables under a fold. */
  readonly folded?: boolean;
} & Exports) {
  const csv = (figure: string) => (text: string) => onCsv(run.attemptId, figure, text);
  const limitations = [...run.limitations, ...limits];
  const trace = run.trace ? (
    <>
      <ScientificChart title={`${run.title} trace`} table={run.trace} validity={run.validity} limitations={limitations}
        onDownloadCsv={csv("relax_trace")} onDownloadPng={(png) => onPng(run.attemptId, "relax_trace", png)} />
      <ResultsTable caption={`${run.title} trace`} table={run.trace} validity={run.validity} onDownloadCsv={csv("relax_trace")} />
    </>
  ) : <EmptyState title="Not available" body="This run stored no relaxation trace." />;
  const positions = run.geometry
    ? <ResultsTable caption={`${run.title} final positions`} table={run.geometry} validity={run.validity} onDownloadCsv={csv("positions")} />
    : <EmptyState title="Not available" body="This run stored no final geometry." />;
  return (
    <section className="ui-stack" aria-label={run.title}>
      <h2>{run.title}</h2>
      <ValidityBadge status={run.validity} />
      {folded && run.geometry ? run.viewport : null}
      {folded ? (
        <details>
          <summary>Trace and positions</summary>
          <div className="ui-stack">{trace}{positions}</div>
        </details>
      ) : <>{trace}{run.geometry ? run.viewport : null}{positions}</>}
    </section>
  );
}

export type Formation =
  | { readonly kind: "none" }
  | { readonly kind: "pending"; readonly state: string }
  | { readonly kind: "failed"; readonly state: string }
  | { readonly kind: "ready"; readonly energy: number; readonly maxDisplacement: number | null };

export type VacancyCompareProps = Exports & {
  readonly runs: readonly RelaxViewModel[];
  readonly displacements: readonly Displacement[];
  readonly formation: Formation;
  readonly blocked: string | null;
  readonly busy: boolean;
  onCompute(): void;
};

function displacementTable(rows: readonly Displacement[]): SeriesTable {
  return {
    x: { id: "id", label: "atom id", unit: "", values: rows.map((r) => r.id) },
    y: [
      { id: "distance", label: "distance from the removed site", unit: unitLabel("distance"), values: rows.map((r) => r.distance) },
      { id: "displacement", label: "displacement", unit: unitLabel("displacement"), values: rows.map((r) => r.displacement) },
    ],
  };
}

export function VacancyCompare(p: VacancyCompareProps) {
  const f = p.formation;
  const moved = worstValidity(p.runs.map((r) => ({ name: `The ${r.title.toLowerCase()} relaxation`, validity: r.validity })));
  return (
    <div className="ui-stack">
      <section className="ui-panel ui-stack" aria-label="Formation energy">
        <h2>Formation energy</h2>
        <p>What it costs to take one atom out of the crystal: both crystals below have settled to their lowest energy.</p>
        <Button variant="primary" busy={p.busy} disabled={p.blocked !== null} {...(p.blocked === null ? {} : { disabledReason: p.blocked })}
          onPress={p.onCompute}>
          Compute formation energy
        </Button>
        {f.kind === "pending" ? <p role="status">The analysis is {f.state}.</p> : null}
        {f.kind === "failed" ? <p role="status">The analysis ended as {f.state}; there is no value.</p> : null}
        {f.kind === "ready" ? (
          <>
            <ValidityBadge status="accepted" />
            <Scalar name={FORMATION_KEY} label="Vacancy formation energy" value={f.energy} unit={unitLabel(FORMATION_KEY)} status="accepted" />
            {f.maxDisplacement === null ? null : (
              <Scalar name="max_displacement" label="Largest displacement" value={f.maxDisplacement}
                unit={unitLabel("max_displacement")} status="accepted" />
            )}
          </>
        ) : null}
      </section>
      <div className="vacancy-pair">
        {p.runs.map((run) => <RelaxResult key={run.attemptId} run={run} folded onCsv={p.onCsv} onPng={p.onPng} />)}
      </div>
      {p.displacements.length > 0 ? (
        <div className="ui-stack">
          {moved.reason === null ? null : <p>{moved.reason}</p>}
          <ResultsTable caption="Displacements" table={displacementTable(p.displacements)} validity={moved.validity}
            onDownloadCsv={(csv) => p.onCsv(p.runs.at(-1)!.attemptId, "displacements", csv)} />
        </div>
      ) : null}
    </div>
  );
}
