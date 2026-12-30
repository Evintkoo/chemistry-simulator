// The H2 curve and its table. A point that may not be trusted is a gap: no value and no line.
import { Checkbox, Link, STATE_WORDS, Text, ValidityBadge, formatNumber, useNumberFormat } from "@bstudio/ui";
import { ScientificChart } from "@bstudio/ui-science";
import { limits } from "../content.ts";
import { scanSeries, type RelativeTo } from "../model/scan.ts";
import { scanRows, scanValidity, type StudyData } from "../model/scanPage.ts";

export type BondScanProps = StudyData & {
  readonly relativeTo: RelativeTo;
  onRelativeTo(relativeTo: RelativeTo): void;
  onDownload(data: Blob, ext: "csv" | "png"): void;
};

export function BondScan(p: BondScanProps) {
  const format = useNumberFormat();
  const rows = scanRows(p);
  const { table, excluded } = scanSeries(p.study, p.summaries, p.relativeTo);
  const number = (value: number, unit: string) => (
    <><span data-value={String(value)} data-unit={unit}>{formatNumber(value, { format })}</span> {unit === "1" ? "" : unit}</>
  );
  return (
    <div className="ui-stack">
      <Checkbox id="quantum-scan-relative" label="Energies relative to the lowest point" checked={p.relativeTo === "minimum"}
        onChange={(checked) => p.onRelativeTo(checked ? "minimum" : "none")} />
      <Text>{excluded} excluded</Text>
      <ScientificChart title="H2 bond scan" table={table} validity={scanValidity(rows.length, excluded)} limitations={limits}
        onDownloadCsv={(csv) => p.onDownload(new Blob([csv], { type: "text/csv" }), "csv")} onDownloadPng={(png) => p.onDownload(png, "png")} />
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
    </div>
  );
}
