import type { SliderProps } from "@bstudio/contracts";
import "./atoms.css";

export function Slider(p: SliderProps) {
  return (
    <span className="ui-field">
      <label htmlFor={p.id}>{p.label}</label>
      <span className="ui-check">
        <input
          id={p.id}
          type="range"
          value={p.value}
          min={p.min}
          max={p.max}
          step={p.step}
          aria-valuetext={p.valueText}
          onChange={(e) => p.onChange(Number(e.target.value))}
        />
        <span className="num" aria-hidden="true">
          {p.valueText}
        </span>
      </span>
    </span>
  );
}
