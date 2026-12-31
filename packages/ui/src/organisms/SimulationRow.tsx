import { useState, type ReactNode } from "react";
import { Menu, type MenuItem } from "../molecules/Menu.tsx";
import "../atoms/atoms.css";
import "./simulations.css";

export type When = { readonly iso: string; readonly text: string };

export type SimulationRun = {
  readonly id: string;
  /** "Run 3" */
  readonly title: string;
  readonly setupLine: string;
  readonly chip: ReactNode;
  readonly when: When;
  readonly href: string;
  onContinue?(): void;
  onRunAgain?(): void;
  onStop?(): void;
};

export type SimulationRowProps = {
  readonly name: string;
  /** Absent when there is no page to open, as for a deleted simulation. */
  readonly href?: string;
  readonly picture?: ReactNode;
  readonly setupLine?: string;
  /** The one state or verdict chip of the newest run. */
  readonly chip?: ReactNode;
  readonly when?: When;
  readonly menu?: readonly MenuItem[];
  /** Present while rows are being selected. */
  readonly selection?: { readonly selected: boolean; onChange(selected: boolean): void };
  /** Present while the name is being edited. */
  readonly rename?: { onSave(name: string): void; onCancel(): void };
  /** Present when the runs can be shown under the row; null while they are read. */
  readonly expand?: { readonly open: boolean; readonly runs: readonly SimulationRun[] | null; onToggle(open: boolean): void };
};

const Time = ({ when }: { readonly when: When }) => (
  <time className="ui-sim-when" dateTime={when.iso}>
    {when.text}
  </time>
);

function Rename({ name, rename }: { readonly name: string; readonly rename: NonNullable<SimulationRowProps["rename"]> }) {
  const [text, setText] = useState(name);
  return (
    <form
      className="ui-sim-rename"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() !== "") rename.onSave(text.trim());
      }}
      onKeyDown={(e) => e.key === "Escape" && rename.onCancel()}
    >
      <input className="ui-input" aria-label="Simulation name" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="ui-btn" data-variant="primary">
        Save
      </button>
      <button type="button" className="ui-btn" data-variant="secondary" onClick={rename.onCancel}>
        Cancel
      </button>
    </form>
  );
}

function Runs({ name, runs }: { readonly name: string; readonly runs: readonly SimulationRun[] | null }) {
  if (runs === null) return <p className="ui-sim-runs ui-sim-line">Reading the runs…</p>;
  if (runs.length === 0) return <p className="ui-sim-runs ui-sim-line">Not run yet.</p>;
  return (
    <ul className="ui-sim-runs" aria-label={`Runs of ${name}`}>
      {runs.map((r) => (
        <li key={r.id}>
          <strong>{r.title}</strong>
          <span className="ui-sim-line">{r.setupLine}</span>
          {r.chip}
          <Time when={r.when} />
          <span className="ui-sim-actions">
            <a className="ui-btn" data-variant="secondary" data-size="sm" href={r.href}>
              Open<span className="sr-only"> {r.title}</span>
            </a>
            {(
              [
                ["Continue", r.onContinue],
                ["Run again", r.onRunAgain],
                ["Stop", r.onStop],
              ] as const
            ).map(
              ([label, act]) =>
                act && (
                  <button key={label} type="button" className="ui-btn" data-variant="secondary" data-size="sm" onClick={act}>
                    {label}
                  </button>
                ),
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One simulation in a list: picture, name, setup line, one chip, time and its actions. */
export function SimulationRow(p: SimulationRowProps) {
  return (
    <li>
      <div className="ui-sim-main">
        {p.selection && (
          <span className="ui-sim-check">
            <input type="checkbox" aria-label={`Select ${p.name}`} checked={p.selection.selected} onChange={(e) => p.selection!.onChange(e.target.checked)} />
          </span>
        )}
        {p.expand && (
          <button type="button" className="ui-btn ui-sim-expand" data-variant="ghost" aria-expanded={p.expand.open} aria-label={`Runs of ${p.name}`} onClick={() => p.expand!.onToggle(!p.expand!.open)}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
              <path d={p.expand.open ? "M3 6l5 5 5-5" : "M6 3l5 5-5 5"} />
            </svg>
          </button>
        )}
        {p.picture !== undefined && <span className="ui-sim-picture">{p.picture}</span>}
        {p.rename ? (
          <Rename name={p.name} rename={p.rename} />
        ) : (
          <span className="ui-sim-text">
            {p.href === undefined ? (
              <strong className="ui-sim-name">{p.name}</strong>
            ) : (
              <a className="ui-sim-name" href={p.href}>
                {p.name}
              </a>
            )}
            {p.setupLine !== undefined && <span className="ui-sim-line">{p.setupLine}</span>}
          </span>
        )}
        <span className="ui-sim-state">
          {p.chip}
          {p.when && <Time when={p.when} />}
        </span>
        {p.menu && <Menu label={`Actions for ${p.name}`} items={p.menu} />}
      </div>
      {p.expand?.open && <Runs name={p.name} runs={p.expand.runs} />}
    </li>
  );
}

export type SimulationListProps = { readonly label: string; readonly children: ReactNode };

export function SimulationList(p: SimulationListProps) {
  return (
    <ul className="ui-sim-list" aria-label={p.label}>
      {p.children}
    </ul>
  );
}
