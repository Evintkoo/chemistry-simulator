import type { ResourceEstimateCardProps } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";
import { Spinner } from "../atoms/Spinner.tsx";
import { UnitText } from "../atoms/UnitText.tsx";
import "./molecules.css";

export function ResourceEstimateCard(p: ResourceEstimateCardProps) {
  return (
    <div className="ui-card ui-stack" role="group" aria-label="Resource estimate">
      {p.loading ? (
        <div className="ui-row">
          <Spinner label="" />
          <span role="status">Estimating</span>
        </div>
      ) : p.estimate === null ? (
        <span>No estimate</span>
      ) : (
        p.estimate.map((row) => (
          <div key={row.label} className="ui-row">
            <span>{row.label}</span>
            <UnitText value={row.value} unit={row.unit} />
            {row.limit !== undefined && row.value > row.limit && <Badge tone="danger" text="Over limit" />}
          </div>
        ))
      )}
      {p.warnings.length > 0 && (
        <ul className="ui-num-list">
          {p.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
