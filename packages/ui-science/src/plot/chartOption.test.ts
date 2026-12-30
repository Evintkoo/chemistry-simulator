import { describe, expect, it } from "vitest";
import { buildChartOption } from "./chartOption.ts";

const opts = { theme: "light" as const, edition: "materials" as const, hidden: new Set<string>() };
const t = {
  x: { id: "s", label: "step", unit: "1", values: [0, 1, 2, 3] },
  y: [{ id: "e", label: "E", unit: "epsilon", values: [-1, null, Number.NaN, 0.1 + 0.2] }],
};
const two = {
  x: { id: "s", label: "step", unit: "1", values: [0, 1] },
  y: [
    { id: "E", label: "E", unit: "epsilon", values: [1, 2] },
    { id: "T", label: "T", unit: "K", values: [3, 4] },
  ],
};

describe("buildChartOption", () => {
  it("leaves gaps and uses canvas tooltips", () => {
    const option = buildChartOption(t, opts);
    expect(option.series[0]?.connectNulls).toBe(false);
    expect(option.series[0]?.data).toEqual([[0, -1], [1, null], [2, null], [3, 0.30000000000000004]]);
    expect(option.tooltip.renderMode).toBe("richText");
  });

  it("puts each unit on its own axis", () => {
    const option = buildChartOption(two, opts);
    expect(option.series.map((s) => s.name)).toEqual(["E", "T"]);
    expect(option.series.map((s) => s.data)).toEqual([[[0, 1], [1, 2]], [[0, 3], [1, 4]]]);
    expect(option.xAxis.name).toBe("step (1)");
    expect(option.yAxis.map((a) => a.name)).toEqual(["epsilon", "K"]);
    expect(option.series[1]?.yAxisIndex).toBe(1);
  });

  it("drops hidden series and respects reduced motion", () => {
    expect(buildChartOption(two, { ...opts, hidden: new Set(["E"]) }).series.map((s) => s.name)).toEqual(["T"]);
    expect(buildChartOption(two, { ...opts, reducedMotion: true }).animation).toBe(false);
  });
});
