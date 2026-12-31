import type { Edition, ScientificChartProps } from "@bstudio/contracts";
import { speciesColor, tokens } from "@bstudio/design-tokens";
import { Button, ChartLegend } from "@bstudio/ui";
import { LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, MarkLineComponent, TitleComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef, useState } from "react";
import { toCsv } from "../units/csv.ts";
import { titleWithValidity } from "../units/quantity.ts";
import { buildChartOption, intervalSummary, pngExport, wrappedTitle } from "./chartOption.ts";
import { dataUrlToBlob } from "./dataUrl.ts";

echarts.use([LineChart, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, TitleComponent, CanvasRenderer]);

type Look = { theme: "light" | "dark"; edition: Edition; reducedMotion: boolean };

function readLook(): Look {
  const root = document.documentElement.dataset;
  const theme = root.theme === "light" || root.theme === "dark"
    ? root.theme
    : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  return {
    theme,
    edition: root.edition === "quantum" ? "quantum" : "materials",
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
}

/** Theme and edition as the page shows them now. */
function useLook(): Look {
  const [look, setLook] = useState(readLook);
  useEffect(() => {
    const update = () => setLook(readLook());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-edition"] });
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", update);
    update();
    return () => {
      observer.disconnect();
      dark.removeEventListener("change", update);
    };
  }, []);
  return look;
}

export function ScientificChart(p: ScientificChartProps) {
  const look = useLook();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const title = titleWithValidity(p.title, p.validity);
  const [width, setWidth] = useState(0);
  const intervals = intervalSummary(p.table);

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const instance = echarts.init(element);
    chart.current = instance;
    const observer = new ResizeObserver(() => {
      instance.resize();
      setWidth(instance.getWidth());
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const option = buildChartOption(p.table, { ...look, hidden });
    const wrapped = wrappedTitle(title, chart.current?.getWidth() ?? width);
    chart.current?.setOption(
      {
        ...option,
        grid: { ...option.grid, top: option.grid.top + wrapped.extra },
        title: { text: title, textStyle: { color: tokens.color[look.theme].ink, fontSize: 16, ...wrapped.textStyle } },
      },
      { notMerge: true },
    );
  }, [p.table, title, look, hidden, width]);

  // Drawn apart from the page's chart, which has its legend and limits in HTML.
  const downloadPng = () => {
    const image = pngExport(p.table, { ...look, hidden, title, limitations: p.limitations, width: host.current?.clientWidth ?? 0 });
    const instance = echarts.init(document.createElement("div"), undefined, { width: image.width, height: image.height });
    instance.setOption(image.option);
    const url = instance.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: tokens.color[look.theme].canvas });
    instance.dispose();
    p.onDownloadPng?.(dataUrlToBlob(url));
  };
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (!next.delete(id)) next.add(id);
    setHidden(next);
  };

  return (
    <figure aria-label={title} style={{ margin: 0 }}>
      <div ref={host} role="img" aria-label={title} style={{ width: "100%", height: 320 }} />
      {intervals.length > 0 && (
        <ul aria-label={`Intervals of ${title}`} style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>
          {intervals.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      <ChartLegend
        items={p.table.y.map((column, index) => ({
          id: column.id,
          label: column.label,
          color: index === 0 ? tokens.accent[look.edition][look.theme] : speciesColor(index),
          visible: !hidden.has(column.id),
        }))}
        onToggle={toggle}
      />
      {p.limitations.length > 0 && (
        <ul>
          {p.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
        </ul>
      )}
      <Button variant="secondary" onPress={() => p.onDownloadCsv(toCsv(p.table))}>Download CSV</Button>
      {p.onDownloadPng !== undefined && <Button variant="secondary" onPress={downloadPng}>Download PNG</Button>}
    </figure>
  );
}
