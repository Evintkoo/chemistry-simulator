// Export charts, drawn on the server from the exact points that go into the JSON beside them (D17).
import * as echarts from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, TitleComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { ChartSpec } from "@bstudio/domain-core/export";

echarts.use([LineChart, GridComponent, TitleComponent, SVGRenderer]);

export const LINE_COLOUR = "#1f77b4";

const label = (axis: { readonly name: string; readonly units: string }) =>
  axis.units === "" ? axis.name : `${axis.name} (${axis.units})`;

/** `points` are drawn as they are: null is a gap, nothing is smoothed, sampled or averaged. */
export function renderSvg(spec: ChartSpec, points: readonly (readonly [number, number | null])[]): string {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 800, height: 480 });
  try {
    chart.setOption({
      animation: false,
      title: { text: spec.title },
      grid: { left: 90, right: 90, top: 60, bottom: 50 },
      xAxis: { type: "value", scale: true, name: label(spec.x), nameLocation: "middle", nameGap: 30 },
      yAxis: { type: spec.log ? "log" : "value", scale: true, name: label(spec.y) },
      series: [{
        type: "line",
        showSymbol: false,
        itemStyle: { color: LINE_COLOUR },
        lineStyle: { color: LINE_COLOUR },
        data: points.map(([x, y]) => [x, y]),
      }],
    });
    return chart.renderToSVGString();
  } finally {
    chart.dispose();
  }
}
