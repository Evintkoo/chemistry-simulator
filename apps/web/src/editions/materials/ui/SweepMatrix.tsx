import { useMemo } from "react";
import { Link, Panel, Select, ValidityBadge } from "@bstudio/ui";
import { ScientificChart } from "@bstudio/ui-science";
import { download } from "../../../app/editionKit.ts";
import { summaryLabel } from "../../../features/results/model/summary.ts";
import { limits } from "../content.ts";
import type { SweepCell } from "../model/sweep.ts";
import { unitLabel } from "../model/units.ts";
import { Scalar } from "./Scalar.tsx";

export type SweepMatrixProps = {
  readonly quantity: string;
  readonly quantities: readonly string[];
  readonly cells: readonly SweepCell[];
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
  const unit = unitLabel(p.quantity);
  const name = summaryLabel(p.quantity);
  // Along temperature, unless the sweep has only one.
  const along = temperatures.length > 1 ? "temperature" : "density";
  const [xs, lines, line] = along === "temperature" ? [temperatures, densities, "Density"] : [densities, temperatures, "Temperature"];
  const other = along === "temperature" ? "density" : "temperature";
  // The chart redraws, and animates again, for every new table: it gets one only when a number changes.
  const table = useMemo(() => ({
    x: { id: along, label: along === "temperature" ? "Temperature" : "Density", unit: along === "temperature" ? "ε/kB" : "atoms per σ³", values: xs },
    y: lines.map((v) => ({
      id: `${other}-${v}`, label: `${line} ${v}`, unit,
      values: xs.map((x) => p.cells.find((c) => c[along] === x && c[other] === v)?.stat.mean ?? null),
      ci95: xs.map((x) => p.cells.find((c) => c[along] === x && c[other] === v)?.stat.ci95 ?? null),
    })),
  }), [JSON.stringify(p.cells.map((c) => [c.temperature, c.density, c.stat.mean, c.stat.ci95])), unit]);
  return (
    <div className="ui-stack">
      <label>
        Show{" "}
        <Select id="sweep-quantity" value={p.quantity} options={p.quantities.map((q) => ({ value: q, label: summaryLabel(q) }))} onChange={p.onQuantity} />
      </label>
      {xs.length > 1 && (
        <Panel title={`${name} against ${along}`}>
          <ScientificChart title={`${name} against ${along}`} table={table} validity={p.cells.some((c) => c.excluded.length > 0) ? "partial" : "accepted"}
            limitations={limits} onDownloadCsv={(csv) => download(new Blob([csv], { type: "text/csv" }), "sweep.csv")}
            onDownloadPng={(png) => download(png, "sweep.png")} />
          {p.cells.some((c) => c.stat.ci95) && <p>The bars are 95% intervals over the seeds.</p>}
        </Panel>
      )}
      <table className="num" aria-label="Sweep matrix">
        <thead>
          <tr>
            <th scope="col">Temperature (ε/kB) by density (atoms per σ³)</th>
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
                    <span data-testid="used" data-value={cell.used}>n={cell.used}</span>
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
