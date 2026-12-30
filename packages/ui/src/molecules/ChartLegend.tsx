import type { ChartLegendProps } from "@bstudio/contracts";
import "../atoms/atoms.css";
import "./molecules.css";

export function ChartLegend(p: ChartLegendProps) {
  return (
    <div className="ui-row" role="group" aria-label="Series">
      {p.items.map((item) => (
        <button key={item.id} type="button" className="ui-btn" data-variant="secondary" data-size="sm" aria-pressed={item.visible} onClick={() => p.onToggle(item.id)}>
          <span className="ui-swatch" aria-hidden="true" style={{ background: item.color }} />
          {item.label}
        </button>
      ))}
    </div>
  );
}
