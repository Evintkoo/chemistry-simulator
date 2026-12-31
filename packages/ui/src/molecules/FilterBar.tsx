import type { Option } from "@bstudio/contracts";
import { useId, useState, type ReactNode } from "react";
import { Select } from "../atoms/Select.tsx";
import { SegmentedControl } from "./SegmentedControl.tsx";
import "./filterbar.css";

export type FilterChoice = {
  readonly label: string;
  readonly value: string;
  readonly options: readonly Option[];
  onChange(value: string): void;
};

export type FilterBarProps = {
  readonly search?: { readonly label: string; readonly value: string; onChange(value: string): void };
  /** A few choices, all visible. */
  readonly segments?: readonly FilterChoice[];
  /** Choices behind a list with a visible label. */
  readonly picks?: readonly FilterChoice[];
  /** Buttons at the far end. */
  readonly children?: ReactNode;
};

function Pick({ choice }: { readonly choice: FilterChoice }) {
  const id = useId();
  return (
    <span className="ui-filterbar-pick">
      <label htmlFor={id}>{choice.label}</label>
      <Select id={id} value={choice.value} options={choice.options} onChange={choice.onChange} />
    </span>
  );
}

export function FilterBar(p: FilterBarProps) {
  const [open, setOpen] = useState(false);
  const filtersId = useId();
  const choices = [...(p.segments ?? []), ...(p.picks ?? [])];
  // Counted against the first option, so that a closed panel still says that something is filtered.
  const set = choices.filter((c) => c.value !== (c.options[0]?.value ?? "")).length;
  return (
    <div className="ui-filterbar">
      {p.search && (
        <input type="search" className="ui-input" aria-label={p.search.label} placeholder={`${p.search.label}…`} value={p.search.value} onChange={(e) => p.search!.onChange(e.target.value)} />
      )}
      {choices.length > 0 && (
        <button type="button" className="ui-btn ui-filterbar-toggle" data-variant="secondary" aria-expanded={open} aria-controls={filtersId} onClick={() => setOpen(!open)}>
          {set === 0 ? "Filter" : `Filter (${set})`}
        </button>
      )}
      <div id={filtersId} className="ui-filterbar-filters" data-open={open ? "" : undefined}>
        {p.segments?.map((s) => <SegmentedControl key={s.label} label={s.label} value={s.value} options={s.options} onChange={s.onChange} />)}
        {p.picks?.map((c) => <Pick key={c.label} choice={c} />)}
      </div>
      {p.children && <div className="ui-filterbar-end">{p.children}</div>}
    </div>
  );
}
