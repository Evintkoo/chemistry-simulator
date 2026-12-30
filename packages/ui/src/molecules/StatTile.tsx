import { formatNumber } from "../atoms/formatNumber.ts";
import { useNumberFormat } from "../atoms/numberFormat.tsx";
import "./molecules.css";

export type StatTileProps = {
  readonly label: string;
  /** null = not available. A string is shown as it is. */
  readonly value: number | string | null;
  readonly unit?: string;
  readonly precision?: number;
  readonly size?: "sm" | "md";
  readonly hint?: string;
};

/** One large number with its plain name. Wrap several in an element with class "ui-stats". */
export function StatTile(p: StatTileProps) {
  const format = useNumberFormat();
  const text = typeof p.value === "number" ? formatNumber(p.value, { precision: p.precision ?? 4, format }) : p.value;
  return (
    <div className="ui-stat" role="group" aria-label={p.label} data-size={p.size ?? "md"}>
      <span className="ui-stat-label">{p.label}</span>
      <span className="ui-stat-value" title={p.value === null ? undefined : String(p.value)}>
        {text === null ? (
          <span role="img" aria-label="not available">
            —
          </span>
        ) : (
          text
        )}
        {text !== null && p.unit && p.unit !== "1" && <span className="ui-stat-unit">{p.unit}</span>}
      </span>
      {p.hint && <span className="ui-stat-hint">{p.hint}</span>}
    </div>
  );
}
