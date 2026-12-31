import { useState } from "react";
import { ErrorText, Label, NumericInput, parseNumeric, Text } from "@bstudio/ui";

/** Only a positive number is passed on; other text stays in the box with its reason. */
export function IsovalueField(p: { readonly value: number; readonly unit: string; onChange(iso: number): void }) {
  const [raw, setRaw] = useState(() => String(p.value));
  const parsed = parseNumeric(raw, {});
  const notPositive = parsed.kind === "ok" && parsed.value <= 0;
  return (
    <div className="ui-stack">
      <Label htmlFor="quantum-isovalue">Isovalue ({p.unit})</Label>
      <NumericInput id="quantum-isovalue" rawValue={raw} invalid={notPositive} onChange={(text) => {
        setRaw(text);
        const next = parseNumeric(text, {});
        if (next.kind === "ok" && next.value > 0) p.onChange(next.value);
      }} />
      <Text muted>The surface joins the points where the field has this value.</Text>
      {notPositive && <ErrorText id="quantum-isovalue-error">The isovalue must be positive</ErrorText>}
    </div>
  );
}
