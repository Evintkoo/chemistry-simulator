// The comparison page: which runs, what differs between them and their results side by side.
import { useState, type ReactNode } from "react";
import type { ComparisonResponse } from "@bstudio/contracts";
import { Button, formatNumber, Sheet, Spinner, useNumberFormat } from "@bstudio/ui";
import { SETTLING } from "../../results/model/summary.ts";
import { keyRows, letterOf, settingWords, shownValue } from "../model/names.ts";
import "./compare.css";

export type Candidate = { readonly id: string; readonly simulation: string; readonly line: string };
type Differences = ComparisonResponse["differences"];

export type CompareBoardProps = {
  /** Finished runs of this kind; null while they are read. */
  readonly candidates: readonly Candidate[] | null;
  readonly chosen: readonly string[];
  readonly names: readonly string[];
  readonly result: ComparisonResponse | null;
  readonly differences: Differences;
  /** Whether the atoms and settings of every run were read: without them nothing is called identical. */
  readonly compared: "yes" | "reading" | "failed";
  /** The setup of one run, read when its row is seen. */
  readonly setupOf: (id: string) => ReactNode;
  /** Why the server will not compare these runs; empty when it will. */
  readonly refused: readonly string[];
  /** Whether allowing model differences would let these runs be compared. */
  readonly allowable: boolean;
  /** Why chosen runs cannot be compared at all: nothing is asked of the server while there is one. */
  readonly unfit: readonly string[];
  readonly extra: ReactNode;
  readonly exportLink: ReactNode;
  readonly onOlder: (() => void) | null;
  onToggle(id: string): void;
  onAnyway(): void;
  onExport(): void;
};

const MOST = 16;

function AddRuns(p: CompareBoardProps & { readonly open: boolean; onClose(): void }) {
  const [sought, setSought] = useState("");
  const found = (p.candidates ?? []).filter((c) => `${c.simulation} ${c.line}`.toLowerCase().includes(sought.trim().toLowerCase()));
  const groups = [...new Set(found.map((c) => c.simulation))];
  return (
    <Sheet open={p.open} title="Add runs" onClose={p.onClose} footer={<Button variant="primary" onPress={p.onClose}>Done</Button>}>
      <label className="compare-search">Search
        <input className="ui-input" type="search" value={sought} onChange={(e) => setSought(e.target.value)} />
      </label>
      {p.candidates === null && <Spinner label="Loading" />}
      {p.candidates?.length === 0 && <p>No finished runs yet. Run a simulation first.</p>}
      {groups.map((simulation) => (
        <fieldset key={simulation} className="compare-group">
          <legend>{simulation}</legend>
          {found.filter((c) => c.simulation === simulation).map((c) => (
            <label key={c.id}>
              <input type="checkbox" checked={p.chosen.includes(c.id)} disabled={!p.chosen.includes(c.id) && p.chosen.length >= MOST}
                onChange={() => p.onToggle(c.id)} /> <span>{p.setupOf(c.id)}{c.line}</span>
            </label>
          ))}
        </fieldset>
      ))}
      {p.onOlder && <Button variant="secondary" onPress={p.onOlder}>Show older runs</Button>}
    </Sheet>
  );
}

function Tables({ result, names, differences, compared }: {
  readonly compared: CompareBoardProps["compared"];
  readonly result: ComparisonResponse; readonly names: readonly string[]; readonly differences: Differences;
}) {
  const format = useNumberFormat();
  const [all, setAll] = useState(false);
  const rows = keyRows(result);
  const number = (v: number | null) => (v === null ? "Not available" : formatNumber(v, { format }));
  const head = (first: string, more: readonly string[] = []) => (
    <thead><tr>{[first, ...names, ...more].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
  );
  return (
    <>
      <h2>What differs</h2>
      {compared === "reading" && <p role="status">Reading the setups…</p>}
      {compared === "failed" && <p role="alert">Some setups could not be read, so differences in the atoms may be missing.</p>}
      {differences.length === 0 ? compared === "yes" && <p>The settings are identical.</p> : (
        <div className="ui-table-wrap" tabIndex={0}>
          <table className="ui-table compare-table" aria-label="What differs">
            {head("Setting")}
            <tbody>
              {differences.map((d) => (
                <tr key={d.path}>
                  <th scope="row" title={d.path}>{settingWords(d.path)}</th>
                  {d.values.map((v, i) => <td key={names[i]}>{shownValue(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2>Results</h2>
      <div className="ui-table-wrap" tabIndex={0}>
        <table className="ui-table compare-table" aria-label="Results">
          {head("Quantity", result.series.length === 2 ? ["Difference"] : [])}
          <tbody>
            {rows.filter((r) => all || r.key).map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.label}{r.unit ? ` (${r.unit})` : ""}</th>
                {r.values.map((v, i) => <td key={names[i]} data-value={v === null ? undefined : String(v)}>{number(v)}{v !== null && r.errors[i] != null && ` ± ${Number(r.errors[i]!.toPrecision(2))}`}{r.settling[i] && <span className="compare-setup-note">{SETTLING}</span>}</td>)}
                {result.series.length === 2 && <td>{number(r.difference)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.some((r) => !r.key) && <Button variant="secondary" onPress={() => setAll(!all)}>{all ? "Key numbers only" : "All numbers"}</Button>}
    </>
  );
}

export function CompareBoard(p: CompareBoardProps) {
  // Arriving from a result there is one run: the next step is to add another.
  const [open, setOpen] = useState(p.chosen.length === 1);
  const simulation = (id: string) => p.candidates?.find((c) => c.id === id)?.simulation ?? "Run";
  return (
    <div className="ui-stack">
      <ul className="compare-chips" aria-label="Runs">
        {p.chosen.map((id, i) => {
          const label = `${p.names[i] ?? letterOf(i)} · ${simulation(id)}`;
          return (
            <li key={id}>
              <span>{label}</span>
              <button type="button" aria-label={`Remove ${label}`} onClick={() => p.onToggle(id)}>✕</button>
            </li>
          );
        })}
        <li><Button variant="secondary" onPress={() => setOpen(true)}>+ Add run</Button></li>
      </ul>
      <AddRuns {...p} open={open} onClose={() => setOpen(false)} />
      {p.chosen.length < 2 && <p>Choose two or more runs to see what differs.</p>}
      {p.unfit.length > 0 && <div role="alert">{p.unfit.map((m) => <p key={m}>{m}</p>)}<p>Remove it, or run it again.</p></div>}
      {p.refused.length > 0 && (
        <div role="alert">
          <p>{p.allowable ? "These runs use different models. Compare anyway?" : "These runs cannot be compared."}</p>
          <ul>{p.refused.map((m) => <li key={m}>{m}</li>)}</ul>
          {p.allowable && <Button variant="secondary" onPress={p.onAnyway}>Compare anyway</Button>}
        </div>
      )}
      {p.chosen.length >= 2 && !p.result && p.refused.length === 0 && p.unfit.length === 0 && <Spinner label="Comparing" />}
      {p.result && (
        <>
          <Tables result={p.result} names={p.names} differences={p.differences} compared={p.compared} />
          {p.extra}
          <div className="ui-row">
            <Button variant="secondary" onPress={p.onExport}>Export comparison</Button>
            {p.exportLink}
          </div>
        </>
      )}
    </div>
  );
}
