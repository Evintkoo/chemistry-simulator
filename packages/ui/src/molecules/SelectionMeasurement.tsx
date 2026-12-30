import type { SelectionMeasurementProps } from "@bstudio/contracts";
import { UnitText } from "../atoms/UnitText.tsx";
import "./molecules.css";

export function SelectionMeasurement(p: SelectionMeasurementProps) {
  return (
    <div className="ui-row" role="status">
      {p.selectedIds.length === 0 ? <span>No selection</span> : <span>Atoms {p.selectedIds.join(", ")}</span>}
      {p.distance !== null && (
        <span>
          Distance <UnitText value={p.distance.value} unit={p.distance.unit} />
        </span>
      )}
    </div>
  );
}
