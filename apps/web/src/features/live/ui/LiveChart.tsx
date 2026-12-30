// A small live chart: one or several quantities on one axis whose scale is written beside it.
import { formatNumber, useNumberFormat } from "@bstudio/ui";
import { chartLayout, type ChartSeries, type Scale } from "../model/charts.ts";
import "./live.css";

export function LiveChart({ title, unit, series, scale, note }: {
  readonly title: string; readonly unit: string; readonly series: readonly ChartSeries[]; readonly scale: Scale;
  readonly note?: string | null;
}) {
  const format = useNumberFormat();
  const write = (v: number) => formatNumber(v, { precision: 3, format });
  const { low, high, paths } = chartLayout(series, scale);
  const units = unit === "" ? "" : ` ${unit}`;
  const newest = (s: ChartSeries) => {
    const value = Array.from(s.values).findLast((v) => v !== null);
    return value === undefined || value === null ? "—" : `${formatNumber(value, { precision: 4, format })}${units}`;
  };
  return (
    <figure className="live-chart">
      <figcaption>
        <span>{title}{scale === "log" ? " (powers of ten)" : ""}</span>
        <ul className="live-legend">
          {series.map((s, i) => (
            <li key={s.id} data-series={i}>
              <span className="live-key" aria-hidden="true" />
              {series.length > 1 ? `${s.label} ` : ""}<span className="num">{newest(s)}</span>
            </li>
          ))}
        </ul>
      </figcaption>
      <div className="live-plot">
        <span className="num" aria-hidden="true">{high === null ? "" : write(high)}</span>
        <span className="num" aria-hidden="true">{low === null ? "" : write(low)}</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
          aria-label={low === null ? `${title}: no values yet` : `${title} so far, on a scale from ${write(low)} to ${write(high!)}${units}`}>
          {paths.map((p, i) => (
            <path key={p.id} data-series={i} d={p.points.map((point, at) => (point === null ? ""
              : `${at === 0 || p.points[at - 1] === null ? "M" : "L"}${(point[0] * 100).toFixed(2)},${(point[1] * 100).toFixed(2)}`)).join("")} />
          ))}
        </svg>
      </div>
      {note ? <p className="live-note">{note}</p> : null}
    </figure>
  );
}
