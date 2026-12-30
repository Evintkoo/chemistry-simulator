// One quantity of the live run: its newest value and the curve so far. Small enough to sit beside the stage.
import { formatNumber, useNumberFormat } from "@bstudio/ui";
import "./live.css";

const WIDTH = 100;
const HEIGHT = 32;

export function Sparkline({ label, unit, values }: {
  readonly label: string; readonly unit: string; readonly values: readonly (number | null)[];
}) {
  const format = useNumberFormat();
  const write = (v: number) => formatNumber(v, { precision: 4, format });
  const known = values.filter((v): v is number => v !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  const x = (i: number) => (values.length === 1 ? WIDTH : (i / (values.length - 1)) * WIDTH);
  const y = (v: number) => (high === low ? HEIGHT / 2 : HEIGHT - 1 - ((v - low) / (high - low)) * (HEIGHT - 2));
  // A missing value lifts the pen.
  const path = values.map((v, i) => (v === null ? "" : `${i === 0 || values[i - 1] === null ? "M" : "L"}${x(i).toFixed(2)},${y(v).toFixed(2)}`)).join("");
  const last = known.at(-1);
  const units = unit === "" ? "" : ` ${unit}`;
  return (
    <div className="live-spark">
      <div className="live-spark-head">
        <span>{label}</span>
        <span className="num">{last === undefined ? "—" : `${write(last)}${units}`}</span>
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img"
        aria-label={last === undefined ? `${label}: no values yet` : `${label} so far, from ${write(low)} to ${write(high)}${units}`}>
        <path d={path} />
      </svg>
    </div>
  );
}
