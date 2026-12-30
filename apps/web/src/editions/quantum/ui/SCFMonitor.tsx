// DS-DQ04: what the running SCF has reported. No percentage and no remaining time: neither is known.
import type { AttemptState } from "@bstudio/contracts";
import { Progress, UnitText } from "@bstudio/ui";
import type { ScfRow } from "../model/scfView.ts";

export type SCFMonitorProps = {
  readonly state: AttemptState;
  readonly running: boolean;
  readonly maxIterations: number | null;
  readonly rows: readonly (ScfRow | { gap: true })[];
};

export function SCFMonitor(p: SCFMonitorProps) {
  const last = p.rows.findLast((r): r is ScfRow => !("gap" in r));
  return (
    <section aria-label="SCF monitor">
      <p role="status">
        State: {p.state}. {last ? `Iteration ${last.iter}` : "No iteration yet"}
        {p.maxIterations === null ? "" : ` of at most ${p.maxIterations}`}.
      </p>
      {p.running && <Progress label="SCF running" value={null} />}
      {p.rows.length > 0 && (
        <table>
          <caption>Iterations received</caption>
          <thead>
            <tr>
              <th scope="col">Iteration</th><th scope="col">E total (hartree)</th><th scope="col">ΔE (hartree)</th>
              <th scope="col">ΔP</th><th scope="col">Residual</th><th scope="col">DIIS size</th>
            </tr>
          </thead>
          <tbody>
            {p.rows.map((row, i) => "gap" in row
              ? <tr key={`gap ${i}`}><td colSpan={6}>Updates were missed</td></tr>
              : (
                <tr key={row.iter}>
                  <th scope="row">{row.iter}</th>
                  <td><UnitText value={row.eTotal} unit="1" /></td>
                  <td><UnitText value={row.deltaE} unit="1" /></td>
                  <td><UnitText value={row.deltaP} unit="1" /></td>
                  <td><UnitText value={row.residual} unit="1" /></td>
                  <td>{row.diis}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
