import { useId } from "react";
import "../atoms/atoms.css";
import "./fields.css";

export type SliderFieldProps = {
  readonly label: string;
  /** Shown in brackets after the label. */
  readonly unit?: string;
  /** The text as typed; it may be empty or not a number. */
  readonly value: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly help?: string;
  readonly error?: string;
  /** The value of the run on screen, set when this one differs from it. */
  readonly was?: string | null;
  readonly disabled?: boolean;
  readonly id?: string;
  onChange(raw: string): void;
};

/** A slider for feel and a number field for the exact value. */
export function SliderField(p: SliderFieldProps) {
  const generated = useId();
  const id = p.id ?? generated;
  const name = p.unit ? `${p.label} (${p.unit})` : p.label;
  const number = Number(p.value);
  const position = p.value.trim() !== "" && Number.isFinite(number) ? Math.min(p.max, Math.max(p.min, number)) : p.min;
  const changed = p.was !== undefined && p.was !== null;
  const describedBy = [p.help && `${id}-help`, p.error && `${id}-error`, changed && `${id}-was`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="ui-slider-field">
      <div className="ui-field-label">
        {changed && <span className="ui-changed" aria-hidden="true" />}
        <label htmlFor={id}>{name}</label>
        {changed && (
          <span id={`${id}-was`} className="ui-was">
            was {p.was}
          </span>
        )}
      </div>
      <div className="ui-field-row">
        <input
          type="range"
          aria-label={`${name} slider`}
          min={p.min}
          max={p.max}
          step={p.step}
          value={position}
          disabled={p.disabled}
          onChange={(e) => p.onChange(String(Number(e.target.value)))}
        />
        <input
          id={id}
          className="ui-input num"
          type="text"
          inputMode="decimal"
          value={p.value}
          disabled={p.disabled}
          aria-invalid={p.error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => p.onChange(e.target.value)}
        />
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
