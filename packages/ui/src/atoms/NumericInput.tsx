import type { NumericInputProps } from "@bstudio/contracts";
import { useState, type KeyboardEvent } from "react";
import { parseNumeric } from "./parseNumeric.ts";
import "./atoms.css";

const MESSAGES = {
  non_finite: "not a finite number",
  invalid: "not a number",
  out_of_range: "out of range",
  incomplete: "incomplete number",
} as const;

/** Shows `rawValue` exactly as typed: never rounded, clamped or blanked. */
export function NumericInput(p: NumericInputProps) {
  const [blurred, setBlurred] = useState(false);
  const parsed = parseNumeric(p.rawValue, { min: p.min, max: p.max });
  const shown = parsed.kind !== "ok" && parsed.kind !== "empty" && (parsed.kind !== "incomplete" || blurred);
  const messageId = `${p.id}-message`;

  const keyDown = (e: KeyboardEvent) => {
    const sign = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (sign === 0 || p.step === undefined || p.disabled || p.readOnly || parsed.kind !== "ok") return;
    e.preventDefault();
    p.onChange(String(Number((parsed.value + sign * p.step).toPrecision(15))));
  };

  return (
    <span className="ui-field">
      <input
        id={p.id}
        className="ui-input num"
        type="text"
        inputMode="decimal"
        value={p.rawValue}
        disabled={p.disabled}
        readOnly={p.readOnly}
        aria-invalid={p.invalid || shown || undefined}
        aria-describedby={[p.describedBy, shown ? messageId : undefined].filter(Boolean).join(" ") || undefined}
        onChange={(e) => {
          setBlurred(false);
          p.onChange(e.target.value);
        }}
        onBlur={() => setBlurred(true)}
        onKeyDown={keyDown}
      />
      {shown && (
        <span id={messageId} className="ui-error">
          {MESSAGES[parsed.kind]}
        </span>
      )}
    </span>
  );
}
