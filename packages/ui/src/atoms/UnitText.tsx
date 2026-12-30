import type { UnitTextProps } from "@bstudio/contracts";
import { formatNumber } from "./formatNumber.ts";
import { useNumberFormat } from "./numberFormat.tsx";
import "./atoms.css";

export function UnitText(p: UnitTextProps) {
  const format = useNumberFormat();
  if (p.value === null) {
    return (
      <span role="img" aria-label="not available">
        —
      </span>
    );
  }
  const unit = p.unit === "" || p.unit === "1" ? "" : ` ${p.unit}`;
  return (
    <span className="num" title={`${String(p.value)}${unit}`}>
      {formatNumber(p.value, { precision: p.precision, format })}
      {unit}
    </span>
  );
}
