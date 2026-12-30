import type { InputProps } from "@bstudio/contracts";
import "./atoms.css";

export function Input(p: InputProps) {
  return (
    <input
      id={p.id}
      className="ui-input"
      type="text"
      value={p.value}
      disabled={p.disabled}
      readOnly={p.readOnly}
      aria-invalid={p.invalid || undefined}
      aria-describedby={p.describedBy}
      onChange={(e) => p.onChange(e.target.value)}
    />
  );
}
