import type { QuantityFieldProps } from "@bstudio/contracts";
import { ErrorText } from "../atoms/ErrorText.tsx";
import { Label } from "../atoms/Label.tsx";
import { NumericInput } from "../atoms/NumericInput.tsx";
import { Select } from "../atoms/Select.tsx";
import { Text } from "../atoms/Text.tsx";
import "./molecules.css";

export function QuantityField(p: QuantityFieldProps) {
  const helpId = `${p.id}-help`;
  const errorId = `${p.id}-errors`;
  const invalid = p.errors.length > 0;
  const describedBy = [p.help && helpId, invalid && errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="ui-stack">
      <Label htmlFor={p.id}>{p.label}</Label>
      <div className="ui-row">
        <NumericInput id={p.id} rawValue={p.raw} min={p.min} max={p.max} readOnly={p.readOnly} invalid={invalid} describedBy={describedBy} onChange={p.onChange} />
        {p.allowedUnits.length < 2 ? (
          <span className="ui-unit">{p.unit}</span>
        ) : (
          <label>
            <span className="sr-only">{p.label} unit</span>
            <Select id={`${p.id}-unit`} value={p.unit} readOnly={p.readOnly} options={p.allowedUnits.map((u) => ({ value: u, label: u }))} onChange={p.onUnitChange} />
          </label>
        )}
      </div>
      {p.help && (
        <span id={helpId}>
          <Text muted>{p.help}</Text>
        </span>
      )}
      {invalid && <ErrorText id={errorId}>{p.errors.join("; ")}</ErrorText>}
    </div>
  );
}
