// DS-DM06: thermodynamic series and summary of an md or mc run.
import type { ResultManifest, SeriesTable, ValidityState } from "@bstudio/contracts";
import { ValidityBadge } from "@bstudio/ui";
import { ResultsTable, ScientificChart } from "@bstudio/ui-science";
import { summaryLabel } from "../../../features/results/model/summary.ts";
import { invalidCount } from "../model/thermo.ts";
import { unitLabel } from "../model/units.ts";
import { ModelLimits } from "./ModelLimits.tsx";
import { Scalar } from "./Scalar.tsx";

export type ThermoResultsPanelProps = {
  readonly table: SeriesTable;
  readonly summary: ResultManifest["summary"];
  readonly validity: ValidityState;
  readonly limitations: readonly string[];
  onExportCsv(figure: string, csv: string): void;
  onExportPng(figure: string, png: Blob): void;
};

const CHARTS = [
  { id: "energy", title: "Energy", columns: ["potential", "kinetic", "total"] },
  { id: "temperature", title: "Temperature", columns: ["temperature"] },
  { id: "pressure", title: "Pressure", columns: ["pressure"] },
  { id: "momentum", title: "Momentum", columns: ["px", "py", "pz"] },
  { id: "acceptance", title: "Acceptance", columns: ["acceptance"] },
];
const AVERAGED = ["potential", "temperature", "pressure"];

/** A run that has no such column has no such chart: an MC run has no kinetic energy or momentum. */
export function ThermoResultsPanel(p: ThermoResultsPanelProps) {
  const summary = p.summary as Record<string, { value: number; units: string } | undefined>;
  const gaps = Object.entries(invalidCount(p.table)).filter(([, n]) => n > 0);
  const scalar = (name: string, value = summary[name]?.value) =>
    value === undefined ? null : (
      <Scalar key={name} name={name} label={summaryLabel(name)} value={value} unit={unitLabel(name)}
        status={p.validity} />
    );
  const lastOf = (id: string) => (p.table.y.find((c) => c.id === id)?.values as ArrayLike<number | null> | undefined)?.[p.table.x.values.length - 1];

  return (
    <section aria-label="Thermodynamics" className="ui-stack">
      <h2>Thermodynamics</h2>
      <ValidityBadge status={p.validity} />
      {gaps.map(([id, n]) => <p key={id} role="status">{`${id}: ${n} non-finite values are drawn as gaps`}</p>)}
      {CHARTS.map((chart) => {
        const y = p.table.y.filter((c) => chart.columns.includes(c.id));
        return y.length === 0 ? null : (
          <ScientificChart key={chart.id} title={chart.title} table={{ x: p.table.x, y }} validity={p.validity} limitations={[]}
            onDownloadCsv={(csv) => p.onExportCsv(chart.id, csv)} onDownloadPng={(png) => p.onExportPng(chart.id, png)} />
        );
      })}
      <h3>Summary</h3>
      {AVERAGED.map((x) => (summary[`${x}_mean`] === undefined ? null : (
        <div key={x} role="group" aria-label={`${summaryLabel(x)} summary`}>
          {scalar(`${x}_mean`)}
          {scalar(`${x}_stderr`) ?? <p>{`${summaryLabel(x)}: uncertainty not available`}</p>}
          {scalar(`${x}_tau_int`)}
          {scalar(`${x}_blocks`)}
        </div>
      )))}
      {scalar("nve_max_energy_dev_over_max_e0_k0")}
      {scalar("mc_acceptance")}
      <h3>Last row</h3>
      {["potential", "total"].map((id) => {
        const value = lastOf(id);
        return value === null || value === undefined ? null
          : <Scalar key={id} name={`${id}_last`} label={`${id === "total" ? "Total energy" : summaryLabel(id)}, last row`} value={value} unit={unitLabel(id)} status={p.validity} />;
      })}
      <ResultsTable caption="Thermodynamic rows" table={p.table} validity={p.validity} onDownloadCsv={(csv) => p.onExportCsv("thermo", csv)} />
      <ModelLimits limitations={p.limitations} />
    </section>
  );
}
