// The curves of an ended run, drawn from what was stored, with the stage's picture marked on them.
import type { SeriesTable } from "@bstudio/contracts";
import { Panel } from "@bstudio/ui";
import { CHARTS, placeOf, stepAt, storedSeries } from "../model/chartSpecs.ts";
import { LiveChart } from "./LiveChart.tsx";
import "./live.css";

export function StoredCharts({ action, table, step, onSeek }: {
  readonly action: string; readonly table: SeriesTable;
  /** The step on the stage; absent where the stage has no stored frames. */
  readonly step?: number | undefined;
  readonly onSeek?: ((step: number) => void) | undefined;
}) {
  const charts = (CHARTS[action] ?? []).map((spec) => ({ spec, series: storedSeries(table, spec) })).filter((c) => c.series.length > 0);
  if (charts.length === 0) return null;
  return (
    <Panel title="Charts">
      <div className="live-charts">
      {charts.map(({ spec, series }) => (
        <LiveChart key={spec.title} title={spec.title} unit={spec.unit} series={series} scale={spec.scale}
          {...(step === undefined ? {} : { playhead: placeOf(table.x.values, step) })}
          {...(onSeek ? { onSeek: (place: number) => onSeek(stepAt(table.x.values, place)) } : {})} />
      ))}
      </div>
    </Panel>
  );
}
