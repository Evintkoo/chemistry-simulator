import type { Column, Edition, SeriesTable } from "@bstudio/contracts";
import { speciesColor, tokens } from "@bstudio/design-tokens";
import { columnHeader } from "../units/csv.ts";

/** A column that may carry a 95% interval per row, drawn as error bars. */
export type ChartColumn = Column & { readonly ci95?: readonly (readonly [number, number] | null | undefined)[] | undefined };
export type ChartTable = { readonly x: Column; readonly y: readonly ChartColumn[] };

type End = { coord: [number, number] };
type ErrorBars = {
  silent: true; animation: false; symbol: [string, string]; symbolSize: [number, number]; symbolRotate: 0;
  label: { show: false }; lineStyle: { type: "solid"; width: number }; data: [End, End][];
};

export type ChartOption = {
  animation: false;
  animationDurationUpdate: 0;
  color: string[];
  textStyle: { color: string; fontFamily: string };
  grid: { left: number; right: number; top: number; bottom: number; containLabel: boolean };
  tooltip: { trigger: "axis"; renderMode: "richText" };
  xAxis: Axis;
  yAxis: Axis[];
  series: { type: "line"; id: string; name: string; yAxisIndex: number; connectNulls: false; showSymbol: boolean; data: [number, number | null][]; markLine?: ErrorBars }[];
};
type Axis = {
  type: "value";
  name: string;
  nameLocation: "middle";
  nameGap: number;
  nameRotate?: number;
  scale: boolean;
  offset?: number;
  min?: number;
  max?: number;
  axisLine: { lineStyle: { color: string } };
  splitLine: { lineStyle: { color: string } };
};

const SYMBOL_LIMIT = 100;
// Room for the tick labels of an axis and the name that runs along it.
const AXIS_WIDTH = 72;
const NAME_ROOM = 24;

const finite = (v: number | null | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A row without an x value has no place on the axis, but the line must not run across it. */
function points(xs: ArrayLike<number | null>, ys: ArrayLike<number | null>): [number, number | null][] {
  const out: [number, number | null][] = [];
  let missed = false;
  for (let row = 0; row < xs.length; row += 1) {
    const at = finite(xs[row]);
    if (at === null) {
      missed = true;
      continue;
    }
    const before = out.at(-1);
    // Halfway to the next row there is a value to break the line at.
    if (missed && before) out.push([(before[0] + at) / 2, null]);
    missed = false;
    out.push([at, finite(ys[row])]);
  }
  return out;
}

/** One upright line with a cap at each end per row that has an interval. */
function errorBars(xs: ArrayLike<number | null>, column: ChartColumn): ErrorBars | null {
  const data: [End, End][] = [];
  for (let row = 0; row < xs.length; row += 1) {
    const at = finite(xs[row]);
    const low = finite(column.ci95?.[row]?.[0]);
    const high = finite(column.ci95?.[row]?.[1]);
    if (at !== null && low !== null && high !== null) data.push([{ coord: [at, low] }, { coord: [at, high] }]);
  }
  return data.length === 0 ? null : {
    silent: true, animation: false, symbol: ["rect", "rect"], symbolSize: [10, 2], symbolRotate: 0,
    label: { show: false }, lineStyle: { type: "solid", width: 1.5 }, data,
  };
}

/** ECharts does not stretch an axis for marks: with intervals, the axis is given the room they need. */
function room(columns: readonly ChartColumn[]): { min: number; max: number } | null {
  if (!columns.some((c) => c.ci95?.some((pair) => pair))) return null;
  const values = columns.flatMap((c) => [...Array.from(c.values), ...(c.ci95 ?? []).flatMap((pair) => pair ?? [])])
    .filter((v): v is number => finite(v) !== null);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.08;
  // Ends on a round step (1, 2 or 5), so that the last tick does not crowd the one before.
  const rough = (high - low + 2 * pad) / 5;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = base * (rough / base > 5 ? 10 : rough / base > 2 ? 5 : rough / base > 1 ? 2 : 1);
  const round = (v: number) => Number(v.toPrecision(12));
  return { min: round(Math.floor((low - pad) / step) * step), max: round(Math.ceil((high + pad) / step) * step) };
}

/** One y axis per unit. Series colors follow the column order, so hiding one keeps the others. */
export function buildChartOption(
  t: ChartTable,
  o: { theme: "light" | "dark"; edition: Edition; hidden: ReadonlySet<string> },
): ChartOption {
  const colors = tokens.color[o.theme];
  const shown = t.y.map((column, index) => ({ column, index })).filter(({ column }) => !o.hidden.has(column.id));
  const units = [...new Set(shown.map(({ column }) => column.unit))];
  // Names run along their axis: at its end, the names of neighbouring axes overlap and a long x name is cut off.
  const axis = (name: string, nameGap: number): Axis => ({
    type: "value",
    name,
    nameLocation: "middle",
    nameGap,
    scale: true,
    axisLine: { lineStyle: { color: colors.borderStrong } },
    splitLine: { lineStyle: { color: colors.border } },
  });
  // The first series of a chart takes the edition's accent.
  const color = (index: number) => (index === 0 ? tokens.accent[o.edition][o.theme] : speciesColor(index));
  return {
    // A curve on its way from old to new values would show numbers that no run produced.
    animation: false,
    animationDurationUpdate: 0,
    color: shown.map(({ index }) => color(index)),
    textStyle: { color: colors.ink, fontFamily: tokens.font },
    grid: {
      left: 16 + NAME_ROOM, right: 16 + (units.length > 1 ? NAME_ROOM : 0) + Math.max(0, units.length - 2) * AXIS_WIDTH,
      top: 56, bottom: 16 + NAME_ROOM, containLabel: true,
    },
    tooltip: { trigger: "axis", renderMode: "richText" },
    xAxis: axis(columnHeader(t.x), 28),
    yAxis: (units.length === 0 ? [""] : units).map((unit, i) =>
      ({
        ...axis(unit, 52), nameRotate: 90, ...(i > 1 ? { offset: (i - 1) * AXIS_WIDTH } : {}),
        ...room(shown.filter(({ column }) => column.unit === unit).map(({ column }) => column)),
      })),
    series: shown.map(({ column }) => ({
      ...(errorBars(t.x.values, column) === null ? {} : { markLine: errorBars(t.x.values, column)! }),
      type: "line",
      id: column.id,
      name: column.label,
      yAxisIndex: units.indexOf(column.unit),
      connectNulls: false,
      showSymbol: t.x.values.length <= SYMBOL_LIMIT,
      data: points(t.x.values, column.values),
    })),
  };
}

/** Only the image needs these: on screen the title, the legend and the limits are in the page. */
export type PngExport = {
  width: number;
  height: number;
  option: ChartOption & {
    title: { text?: string; subtext?: string; left: number; top?: number; bottom?: number; textStyle?: object; subtextStyle?: object }[];
    legend: { show: true; data: string[]; orient: "vertical"; left: number; bottom: number; itemHeight: number; itemGap: number; textStyle: object };
  };
};

const PLOT_HEIGHT = 320;
const ROW = 20;
const CHARACTER = 7;
const NAMED_AXIS = 40;
const MIN_WIDTH = 640;

/** The option of the exported PNG: the chart with its title, validity, legend, named axes and model limits. */
export function pngExport(
  t: ChartTable,
  o: { theme: "light" | "dark"; edition: Edition; hidden: ReadonlySet<string>; title: string; limitations: readonly string[]; width: number },
): PngExport {
  const chart = buildChartOption(t, o);
  const colors = tokens.color[o.theme];
  const shown = t.y.filter((column) => !o.hidden.has(column.id));
  const units = [...new Set(shown.map((column) => column.unit))];
  const axisName = (unit: string) => {
    // "g, run …" for each of many runs is one quantity: name it once; the legend tells the runs apart.
    const labels = [...new Set(shown.filter((column) => column.unit === unit).map((column) => column.label.split(", ")[0]))].join(", ");
    return columnHeader({ label: labels.length <= NAMED_AXIS ? labels : "", unit } as SeriesTable["x"]).trim();
  };
  const width = Math.max(o.width, MIN_WIDTH);
  const perLine = Math.floor((width - 32) / CHARACTER);
  const lines = o.limitations.reduce((n, limit) => n + Math.ceil(limit.length / perLine), 0);
  const limitsHeight = lines === 0 ? 0 : lines * ROW + 8;
  const legendHeight = shown.length * ROW + 8;
  return {
    width,
    height: PLOT_HEIGHT + legendHeight + limitsHeight,
    option: {
      ...chart,
      yAxis: chart.yAxis.map((axis, i) => (units[i] === undefined ? axis : { ...axis, name: axisName(units[i]) })),
      grid: { ...chart.grid, bottom: chart.grid.bottom + legendHeight + limitsHeight },
      title: [
        { text: o.title, left: 8, top: 8, textStyle: { color: colors.ink, fontSize: 16 } },
        ...(lines === 0 ? [] : [{
          subtext: o.limitations.join("\n"), left: 8, bottom: 0,
          subtextStyle: { color: colors.ink, fontSize: 12, lineHeight: ROW, width: width - 32, overflow: "break" },
        }]),
      ],
      legend: {
        show: true, data: shown.map((column) => column.label), orient: "vertical", left: 16, bottom: limitsHeight + 8,
        itemHeight: 8, itemGap: ROW - 14, textStyle: { color: colors.ink },
      },
    },
  };
}

/** The title broken to the width of the chart, and how much lower the plot then starts. */
export function wrappedTitle(text: string, width: number): { textStyle: { width: number; overflow: "break"; lineHeight: number }; extra: number } {
  const room = Math.max(width - 16, 80);
  // About 9 px per character at the title's 16 px, on the generous side.
  const lines = Math.max(1, Math.ceil((text.length * 9) / room));
  return { textStyle: { width: room, overflow: "break", lineHeight: 20 }, extra: (lines - 1) * 20 };
}

/** What the error bars show, in words. */
export function intervalSummary(t: ChartTable): string[] {
  return t.y.flatMap((column) => (column.ci95 ?? []).flatMap((pair, row) => {
    const value = column.values[row];
    const at = t.x.values[row];
    if (!pair || typeof value !== "number" || typeof at !== "number") return [];
    const n = (v: number) => String(Number(v.toPrecision(6)));
    const unit = column.unit === "" ? "" : ` ${column.unit}`;
    return [`${column.label}, ${t.x.label} ${n(at)}: ${n(value)}${unit}, 95% interval ${n(pair[0])} to ${n(pair[1])}${unit}`];
  }));
}
