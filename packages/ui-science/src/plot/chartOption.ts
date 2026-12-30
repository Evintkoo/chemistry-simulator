import type { Edition, SeriesTable } from "@bstudio/contracts";
import { speciesColor, tokens } from "@bstudio/design-tokens";
import { columnHeader } from "../units/csv.ts";

export type ChartOption = {
  animation: boolean;
  color: string[];
  textStyle: { color: string; fontFamily: string };
  grid: { left: number; right: number; top: number; bottom: number; containLabel: boolean };
  tooltip: { trigger: "axis"; renderMode: "richText" };
  xAxis: Axis;
  yAxis: Axis[];
  series: { type: "line"; id: string; name: string; yAxisIndex: number; connectNulls: false; showSymbol: boolean; data: [number, number | null][] }[];
};
type Axis = {
  type: "value";
  name: string;
  scale: boolean;
  offset?: number;
  axisLine: { lineStyle: { color: string } };
  splitLine: { lineStyle: { color: string } };
};

const SYMBOL_LIMIT = 100;

const finite = (v: number | null | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One y axis per unit. Series colors follow the column order, so hiding one keeps the others. */
export function buildChartOption(
  t: SeriesTable,
  o: { theme: "light" | "dark"; edition: Edition; hidden: ReadonlySet<string>; reducedMotion?: boolean },
): ChartOption {
  const colors = tokens.color[o.theme];
  const shown = t.y.map((column, index) => ({ column, index })).filter(({ column }) => !o.hidden.has(column.id));
  const units = [...new Set(shown.map(({ column }) => column.unit))];
  const axis = (name: string): Axis => ({
    type: "value",
    name,
    scale: true,
    axisLine: { lineStyle: { color: colors.borderStrong } },
    splitLine: { lineStyle: { color: colors.border } },
  });
  // The first series of a chart takes the edition's accent.
  const color = (index: number) => (index === 0 ? tokens.accent[o.edition][o.theme] : speciesColor(index));
  return {
    animation: o.reducedMotion !== true,
    color: shown.map(({ index }) => color(index)),
    textStyle: { color: colors.ink, fontFamily: tokens.font },
    grid: { left: 16, right: 16 + Math.max(0, units.length - 2) * 56, top: 56, bottom: 16, containLabel: true },
    tooltip: { trigger: "axis", renderMode: "richText" },
    xAxis: axis(columnHeader(t.x)),
    yAxis: (units.length === 0 ? [""] : units).map((unit, i) => ({ ...axis(unit), ...(i > 1 ? { offset: (i - 1) * 56 } : {}) })),
    series: shown.map(({ column }) => ({
      type: "line",
      id: column.id,
      name: column.label,
      yAxisIndex: units.indexOf(column.unit),
      connectNulls: false,
      showSymbol: t.x.values.length <= SYMBOL_LIMIT,
      // A row without an x value has no place on the axis.
      data: Array.from(t.x.values, (x, row): [number, number | null] | null => {
        const at = finite(x);
        return at === null ? null : [at, finite(column.values[row])];
      }).filter((point) => point !== null),
    })),
  };
}
