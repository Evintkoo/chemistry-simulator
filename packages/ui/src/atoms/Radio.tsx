import type { RadioProps } from "@bstudio/contracts";
import "./atoms.css";

export function Radio(p: RadioProps) {
  return (
    <fieldset className="ui-radio">
      <legend>{p.legend}</legend>
      {p.options.map((o) => (
        <label key={o.value} className="ui-check">
          <input type="radio" name={p.name} value={o.value} checked={o.value === p.value} disabled={o.disabled} onChange={() => p.onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}
