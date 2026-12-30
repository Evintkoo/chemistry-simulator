// The H2 molecule at a chosen distance beside the energy curve, with the table folded under it. A point that may
// not be trusted is a gap: no value and no line.
import { useState } from "react";
import { Checkbox, Link, Panel, STATE_WORDS, StageLayout, StatTile, Text, TransportBar, ValidityBadge, formatNumber, useNumberFormat } from "@bstudio/ui";
import { ScientificChart, SimulationStage } from "@bstudio/ui-science";
import { limits } from "../content.ts";
import { scanSeries, type RelativeTo } from "../model/scan.ts";
import { scanRows, scanValidity, type StudyData } from "../model/scanPage.ts";
import "./study.css";

export type BondScanProps = StudyData & {
  readonly relativeTo: RelativeTo;
  onRelativeTo(relativeTo: RelativeTo): void;
  onDownload(data: Blob, ext: "csv" | "png"): void;
};

export function BondScan(p: BondScanProps) {
  const format = useNumberFormat();
  const rows = scanRows(p);
  const { table, excluded } = scanSeries(p.study, p.summaries, p.relativeTo);
  // The lowest trusted point is what a bond scan is run to find, so it is shown first.
  const [chosen, choose] = useState<number | null>(null);
  const lowest = rows.reduce((best, row, i) =>
    (row.eTotal !== null && (rows[best]?.eTotal ?? Infinity) > row.eTotal ? i : best), 0);
  const at = Math.min(chosen ?? lowest, Math.max(rows.length - 1, 0));
  const shown = rows[at];
  const distanceWords = shown ? `${formatNumber(shown.distanceAngstrom, { precision: 3, format })} Å` : "";
  const molecule = shown ? {
    kind: "molecule" as const, unit: "bohr" as const,
    atoms: [-1, 1].map((side) => ({ z: 1, position: [0, 0, (side * shown.distanceBohr) / 2] as const })),
  } : null;
  const number = (value: number, unit: string) => (
    <><span data-value={String(value)} data-unit={unit}>{formatNumber(value, { format })}</span> {unit === "1" ? "" : unit}</>
  );
  return (
    <div className="ui-stack">
      <div className="scan-pair">
        <StageLayout label="Molecule at the chosen distance"
          stage={<SimulationStage label="Molecule at the chosen distance" data={molecule} empty="This study has no points." height="100%" />}
          transport={rows.length > 1 && (
            <TransportBar paused={false}
              scrubber={{ value: at, max: rows.length - 1, valueText: `${distanceWords} (point ${at + 1} of ${rows.length})`, onChange: choose }} />
          )} />
        <Panel title="Energy against distance">
          <ScientificChart title="H2 bond scan" table={table} validity={scanValidity(rows.length, excluded)} limitations={limits}
            onDownloadCsv={(csv) => p.onDownload(new Blob([csv], { type: "text/csv" }), "csv")} onDownloadPng={(png) => p.onDownload(png, "png")} />
          <Checkbox id="quantum-scan-relative" label="Energies relative to the lowest point" checked={p.relativeTo === "minimum"}
            onChange={(checked) => p.onRelativeTo(checked ? "minimum" : "none")} />
          <Text>{excluded} excluded</Text>
        </Panel>
      </div>
      {shown && (
        <div className="ui-row scan-numbers">
          <StatTile label="Distance" value={shown.distanceAngstrom} precision={3} unit="Å" />
          <StatTile label="Total energy" value={shown.eTotal} precision={6} unit="hartree"
            {...(shown.eTotal === null ? { hint: "Not trusted, so not shown" } : {})} />
          <ValidityBadge status={shown.state === "nonconverged" ? "nonconverged" : (shown.validity ?? "unavailable")} />
        </div>
      )}
      <details>
        <summary>All points</summary>
      <div className="ui-table-wrap" tabIndex={0}>
        <table className="ui-table">
          <caption>Bond scan points</caption>
          <thead>
            <tr>
              {["Point", "Distance (bohr)", "Distance (angstrom)", "State", "Iterations", "E_total (hartree)", "Validity"].map((h) => (
                <th key={h} scope="col">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.index} data-point={row.index + 1}>
                <th scope="row"><Link href={row.href}>Point {row.index + 1}</Link></th>
                <td data-column="bohr">{number(row.distanceBohr, "bohr")}</td>
                <td data-column="angstrom">{number(row.distanceAngstrom, "angstrom")}</td>
                <td data-column="state">{STATE_WORDS[row.state]}</td>
                <td data-column="iterations">{row.iterations === null ? "—" : number(row.iterations, "1")}</td>
                <td data-column="energy">{row.eTotal === null ? "—" : number(row.eTotal, "hartree")}</td>
                <td>
                  <ValidityBadge status={row.state === "nonconverged" ? "nonconverged" : (row.validity ?? "unavailable")} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </details>
    </div>
  );
}
