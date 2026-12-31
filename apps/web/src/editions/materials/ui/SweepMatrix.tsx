import { useMemo } from "react";
import { Link, Select, ValidityBadge } from "@bstudio/ui";
import { ScientificChart } from "@bstudio/ui-science";
import { download } from "../../../app/editionKit.ts";
import { SETTLING, summaryLabel } from "../../../features/results/model/summary.ts";
import { limits } from "../content.ts";
import type { SweepCell } from "../model/sweep.ts";
import { sweepCharts } from "../model/sweepChart.ts";
import { unitLabel } from "../model/units.ts";
import { Scalar } from "./Scalar.tsx";

export type SweepMatrixProps = {
  readonly quantity: string;
  readonly quantities: readonly string[];
  readonly cells: readonly SweepCell[];
  /** The measured mean temperature of each cell, for runs that only start at their temperature. */
  readonly settled?: readonly SweepCell[] | null | undefined;
  /** One link per point, to open its attempt. */
  readonly links: readonly { readonly index: number; readonly temperature: number; readonly density: number; readonly label: string; readonly href: string }[];
  onQuantity(name: string): void;
};

const unique = (values: readonly number[]) => [...new Set(values)].sort((a, b) => a - b);

/** "1 interrupted, 2 failed" */
function exclusions(cell: SweepCell): string {
  const counts = new Map<string, number>();
  for (const e of cell.excluded) {
    const word = e.state === "succeeded" ? "not accepted" : e.state;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts].map(([word, n]) => `${n} ${word}`).join(", ");
}

export function SweepMatrix(p: SweepMatrixProps) {
  const temperatures = unique(p.cells.map((c) => c.temperature));
  const densities = unique(p.cells.map((c) => c.density));
  const at = (from: readonly SweepCell[], t: number, d: number) => from.find((c) => c.temperature === t && c.density === d);
  const unit = unitLabel(p.quantity);
  const name = summaryLabel(p.quantity);
  const settled = p.settled ?? null;
  // The chart redraws, and animates again, for every new table: it gets one only when a number changes.
  const drawn = useMemo(() => sweepCharts(p.cells, p.quantity, settled),
    [JSON.stringify([p.cells.map((c) => [c.temperature, c.density, c.stat.mean, c.stat.ci95]), settled?.map((c) => c.stat.mean)]), p.quantity]);
  return (
    <div className="ui-stack">
      <label>
        Show{" "}
        <Select id="sweep-quantity" value={p.quantity} options={p.quantities.map((q) => ({ value: q, label: summaryLabel(q) }))} onChange={p.onQuantity} />
      </label>
      {/* Each chart carries its own title; no second heading around it. */}
      {drawn.charts.map((chart) => (
        <ScientificChart key={chart.key} table={chart} validity={p.cells.some((c) => c.excluded.length > 0) ? "partial" : "accepted"}
          title={`${name} against ${drawn.along}${drawn.charts.length > 1 ? `, density ${chart.key}` : ""}`}
          limitations={limits} onDownloadCsv={(csv) => download(new Blob([csv], { type: "text/csv" }), "sweep.csv")}
          onDownloadPng={(png) => download(png, "sweep.png")} />
      ))}
      {drawn.measured && <p>Plotted against the temperature each run settled at (its measured mean), not the one it started at.</p>}
      {p.cells.some((c) => c.stat.ci95) && <p>The bars are 95% intervals over the seeds.</p>}
      <table className="num" aria-label="Sweep matrix">
        <thead>
          <tr>
            <th scope="col">{settled ? "Starting temperature" : "Temperature"} (ε/kB) by density (atoms per σ³)</th>
            {densities.map((d) => <th key={d} scope="col">{d}</th>)}
          </tr>
        </thead>
        <tbody>
          {temperatures.map((t) => (
            <tr key={t}>
              <th scope="row">{t}</th>
              {densities.map((d) => {
                const cell = p.cells.find((c) => c.temperature === t && c.density === d);
                if (!cell) return <td key={d} />;
                return (
                  <td key={d} data-testid={`cell-${t}-${d}`}>
                    <span data-testid="used" data-value={cell.used}>{cell.used === 1 ? "1 run" : `${cell.used} runs`}</span>
                    {cell.stat.mean === null ? <p>Not available: no accepted run</p> : (
                      <>
                        <Scalar name={`mean-${t}-${d}`} label={name} value={cell.stat.mean} unit={unit} status="accepted" />
                        <ValidityBadge status="accepted" />
                      </>
                    )}
                    {cell.stat.ci95 ? (
                      <p data-testid="interval" data-lo={String(cell.stat.ci95[0])} data-hi={String(cell.stat.ci95[1])}>
                        95% interval {cell.stat.ci95[0].toPrecision(6)} to {cell.stat.ci95[1].toPrecision(6)} {unit}
                      </p>
                    ) : null}
                    {settled && at(settled, t, d)?.stat.mean != null && <p>measured T {at(settled, t, d)!.stat.mean!.toPrecision(3)}</p>}
                    {cell.settling && <p>{SETTLING}</p>}
                    {cell.excluded.length > 0 ? <p>{exclusions(cell)}</p> : null}
                    <ul className="ui-plain">
                      {p.links.filter((l) => l.temperature === t && l.density === d).map((l) => (
                        <li key={l.index}><Link href={l.href}>{l.label}</Link></li>
                      ))}
                    </ul>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
