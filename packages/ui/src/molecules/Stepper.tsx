import { useId } from "react";
import "../atoms/atoms.css";
import "./fields.css";

export type StepperProps = {
  readonly label: string;
  readonly value: number;
  /** The allowed values in rising order; a value between two of them steps to its neighbour. */
  readonly options: readonly number[];
  readonly help?: string;
  readonly error?: string;
  readonly was?: string | null;
  readonly disabled?: boolean;
  onChange(value: number): void;
};

export function Stepper(p: StepperProps) {
  const id = useId();
  const lower = p.options.filter((v) => v < p.value).at(-1);
  const higher = p.options.find((v) => v > p.value);
  const changed = p.was !== undefined && p.was !== null;
  return (
    <div
      className="ui-stepper"
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={[p.help && `${id}-help`, p.error && `${id}-error`, changed && `${id}-was`].filter(Boolean).join(" ") || undefined}
    >
      <div className="ui-field-label">
        {changed && <span className="ui-changed" aria-hidden="true" />}
        <span id={`${id}-label`}>{p.label}</span>
        {changed && (
          <span id={`${id}-was`} className="ui-was">
            was {p.was}
          </span>
        )}
      </div>
      <div className="ui-stepper-buttons">
        <button type="button" className="ui-btn" aria-label={`Fewer: ${p.label}`} disabled={p.disabled || lower === undefined} onClick={() => lower !== undefined && p.onChange(lower)}>
          −
        </button>
        <output aria-live="polite">{p.value}</output>
        <button type="button" className="ui-btn" aria-label={`More: ${p.label}`} disabled={p.disabled || higher === undefined} onClick={() => higher !== undefined && p.onChange(higher)}>
          +
        </button>
      </div>
      {p.help && (
        <p id={`${id}-help`} className="ui-field-help">
          {p.help}
        </p>
      )}
      {p.error && (
        <p id={`${id}-error`} className="ui-field-error" role="alert">
          {p.error}
        </p>
      )}
    </div>
  );
}
