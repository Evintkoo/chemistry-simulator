import type { MetricValueProps } from "@bstudio/contracts";
import { UnitText } from "../atoms/UnitText.tsx";
import { ValidityBadge } from "./ValidityBadge.tsx";
import "./molecules.css";

/** A value that is unavailable is never shown, whatever number arrived with it. */
export function MetricValue(p: MetricValueProps) {
  return (
    <div className="ui-metric" role="group" aria-label={p.label}>
      <span>{p.label}</span>
      <span className="ui-metric-value">
        <UnitText value={p.status === "unavailable" ? null : p.value} unit={p.unit} precision={p.precision} />
      </span>
      {p.status !== "accepted" && <ValidityBadge status={p.status} />}
    </div>
  );
}
