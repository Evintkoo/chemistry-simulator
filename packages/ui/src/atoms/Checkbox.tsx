import type { CheckboxProps } from "@bstudio/contracts";
import "./atoms.css";

export function Checkbox(p: CheckboxProps) {
  return (
    <label className="ui-check" htmlFor={p.id}>
      <input id={p.id} type="checkbox" checked={p.checked} disabled={p.disabled} onChange={(e) => p.onChange(e.target.checked)} />
      {p.label}
    </label>
  );
}
