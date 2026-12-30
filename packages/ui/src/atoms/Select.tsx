import type { SelectProps } from "@bstudio/contracts";
import "./atoms.css";

export function Select(p: SelectProps) {
  return (
    <select
      id={p.id}
      className="ui-input"
      value={p.value}
      disabled={p.disabled || p.readOnly}
      aria-invalid={p.invalid || undefined}
      aria-describedby={p.describedBy}
      onChange={(e) => p.onChange(e.target.value)}
    >
      {p.options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
