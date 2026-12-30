import type { ModelCapabilityPickerProps } from "@bstudio/contracts";
import { useId } from "react";
import { Text } from "../atoms/Text.tsx";
import "./organisms.css";

export function ModelCapabilityPicker(p: ModelCapabilityPickerProps) {
  const name = useId();
  return (
    <fieldset className="ui-radio">
      <legend>Method</legend>
      {p.options.map((o) => (
        <div key={o.value}>
          <label className="ui-check">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === p.value}
              disabled={o.disabled}
              aria-describedby={o.reason ? `${name}-${o.value}` : undefined}
              onChange={() => p.onChange(o.value)}
            />
            {o.label}
          </label>
          {o.reason && (
            <span id={`${name}-${o.value}`}>
              <Text muted>{o.reason}</Text>
            </span>
          )}
        </div>
      ))}
    </fieldset>
  );
}
