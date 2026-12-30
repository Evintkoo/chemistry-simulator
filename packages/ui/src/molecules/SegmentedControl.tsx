import type { Option } from "@bstudio/contracts";
import { useId } from "react";
import "./molecules.css";

export type SegmentedControlProps = {
  readonly label: string;
  readonly value: string;
  readonly options: readonly Option[];
  readonly disabled?: boolean;
  /** Show the label beside the control instead of only reading it out. */
  readonly showLabel?: boolean;
  onChange(value: string): void;
};

/** A few exclusive choices in one row; native radios, so arrow keys work. */
export function SegmentedControl(p: SegmentedControlProps) {
  const name = useId();
  return (
    <fieldset className="ui-segments" disabled={p.disabled}>
      <legend className={p.showLabel ? "ui-segments-label" : "sr-only"}>{p.label}</legend>
      {p.options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} value={o.value} checked={o.value === p.value} disabled={o.disabled} onChange={() => p.onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
