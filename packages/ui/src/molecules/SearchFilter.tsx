import type { SearchFilterProps } from "@bstudio/contracts";
import { useId } from "react";
import { Select } from "../atoms/Select.tsx";
import "./molecules.css";

export function SearchFilter(p: SearchFilterProps) {
  const prefix = useId();
  return (
    <div className="ui-row" role="search">
      <label>
        Search <input className="ui-input" type="search" value={p.query} onChange={(e) => p.onQuery(e.target.value)} />
      </label>
      {p.filters.map((f) => (
        <label key={f.id}>
          {f.label} <Select id={`${prefix}-${f.id}`} value={f.value} options={f.options} onChange={(v) => p.onFilter(f.id, v)} />
        </label>
      ))}
    </div>
  );
}
