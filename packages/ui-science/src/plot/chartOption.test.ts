import { describe, expect, it } from "vitest";
import { buildChartOption, pngExport, intervalSummary, wrappedTitle } from "./chartOption.ts";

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

  it("breaks the line where a row has no x, as the table shows a gap there", () => {
    const missed = { x: { ...t.x, values: [0, 1, null, 3, null] }, y: [{ ...t.y[0]!, values: [1, 2, null, 4, null] }] };
    expect(buildChartOption(missed, opts).series[0]?.data).toEqual([[0, 1], [1, 2], [2, null], [3, 4]]);
  });

  it("puts each unit on its own axis", () => {
    const option = buildChartOption(two, opts);
    expect(option.series.map((s) => s.name)).toEqual(["E", "T"]);
    expect(option.series.map((s) => s.data)).toEqual([[[0, 1], [1, 2]], [[0, 3], [1, 4]]]);
    expect(option.xAxis.name).toBe("step (1)");
    expect(option.yAxis.map((a) => a.name)).toEqual(["epsilon", "K"]);
    expect(option.series[1]?.yAxisIndex).toBe(1);
  });

  it("drops hidden series", () => {
    expect(buildChartOption(two, { ...opts, hidden: new Set(["E"]) }).series.map((s) => s.name)).toEqual(["T"]);
  });

  // Between two states a curve would show numbers that no run produced.
  it("never animates data, neither at first nor on an update", () => {
    const option = buildChartOption(two, opts);
    expect([option.animation, option.animationDurationUpdate]).toEqual([false, 0]);
  });
});

describe("pngExport", () => {
  const out = pngExport(two, { ...opts, title: "Energy (Partial)", limitations: ["One seed", "Short run"], width: 600 });

  it("draws the title with its validity, a legend of the shown series and axes named with units", () => {
    expect(out.option.title[0]?.text).toBe("Energy (Partial)");
    expect(out.option.legend).toMatchObject({ show: true, data: ["E", "T"] });
    expect(out.option.yAxis.map((a) => a.name)).toEqual(["E (epsilon)", "T (K)"]);
    // Along the axis, so that neighbouring names cannot run into each other and none is cut off at an edge.
    expect(out.option.yAxis.map((a) => [a.nameLocation, a.nameRotate])).toEqual([["middle", 90], ["middle", 90]]);
    expect(out.option.xAxis.nameLocation).toBe("middle");
    expect(out.option.xAxis.name).toBe("step (1)");
    expect(out.option.animation).toBe(false);
  });

  it("writes the model limits and makes room for them and the legend", () => {
    expect(out.option.title[1]?.subtext).toBe("One seed\nShort run");
    const bare = pngExport(two, { ...opts, hidden: new Set(["T"]), title: "Energy", limitations: [], width: 600 });
    expect(bare.option.legend.data).toEqual(["E"]);
    expect(out.height).toBeGreaterThan(bare.height);
    expect(out.option.grid.bottom).toBeGreaterThan(bare.option.grid.bottom);
  });

  it("names a crowded axis by its unit and wraps long limits", () => {
    const many = { x: two.x, y: ["a", "b", "c", "d"].map((id) => ({ id, label: `g, run 00000000-0000-4000-8000-${id}`, unit: "1", values: [1, 2] })) };
    const crowded = pngExport(many, { ...opts, title: "g(r)", limitations: ["x".repeat(400)], width: 600 });
    expect(crowded.option.yAxis[0]?.name).toBe("g (1)");
    expect(crowded.height).toBeGreaterThan(pngExport(many, { ...opts, title: "g(r)", limitations: ["x"], width: 600 }).height);
  });
});

it("is never drawn narrower than its axes need", () => {
  expect(pngExport(two, { ...opts, title: "Energy", limitations: [], width: 250 }).width).toBe(640);
});

it("draws the 95% intervals as error bars, with room on the axis and in words", () => {
  const table = {
    x: { id: "t", label: "Temperature", unit: "", values: [1, 2] },
    y: [{ id: "e", label: "Energy", unit: "ε", values: [-5, -4], ci95: [[-6, -4.5], null] as const }],
  };
  const option = buildChartOption(table, { theme: "light", edition: "materials", hidden: new Set() });
  expect(option.series[0]?.markLine?.data).toEqual([[{ coord: [1, -6] }, { coord: [1, -4.5] }]]);
  expect(option.yAxis[0]!.min).toBeLessThan(-6);
  expect(option.yAxis[0]!.max).toBeGreaterThan(-4);
  expect(intervalSummary(table)).toEqual(["Energy, Temperature 1: -5 ε, 95% interval -6 to -4.5 ε"]);
});

it("breaks a long title into lines on a narrow chart", () => {
  expect(wrappedTitle("Energy", 390).extra).toBe(0);
  const long = wrappedTitle("Potential energy per atom against temperature (Partial)", 350);
  expect(long.textStyle.width).toBe(334);
  expect(long.extra).toBe(20);
});

it("gives error bars room when all values are equal, and offsets a third axis", () => {
  const column = (id: string, unit: string, values: number[], ci95?: ([number, number] | null)[]) => ({ id, label: id, unit, values, ...(ci95 ? { ci95 } : {}) });
  const x = { id: "x", label: "x", unit: "", values: [1] };
  const room = (v: number) => buildChartOption({ x, y: [column("a", "u", [v], [[v, v]]), column("b", "u", [v])] }, opts).yAxis[0]!;
  expect([room(5).min! < 5, room(5).max! > 5]).toEqual([true, true]);
  expect([room(0).min! < 0, room(0).max! > 0]).toEqual([true, true]);
  for (const high of [1, 2, 3, 4, 6, 8, 11, 14, 27, 60]) {
    const axis = buildChartOption({ x, y: [column("a", "u", [0], [[0, high]])] }, opts).yAxis[0]!;
    expect(axis.max!).toBeGreaterThanOrEqual(high);
  }
  const three = buildChartOption({ x, y: [column("a", "u", [1]), column("b", "v", [1]), column("c", "w", [1])] }, opts);
  expect(three.yAxis.map((a) => "offset" in a)).toEqual([false, false, true]);
});

it("drops a long axis name, keeps an axis of nothing, and writes intervals without a unit", () => {
  const x = { id: "x", label: "x", unit: "", values: [1] };
  const long = { id: "a", label: "a quantity with a name far too long to run along the axis", unit: "", values: [1], ci95: [[0, 2]] as [number, number][] };
  const look = { ...opts, title: "T", limitations: [], width: 100 };
  expect(pngExport({ x, y: [long] }, look).option.yAxis[0]!.name).toBe("");
  expect(pngExport({ x, y: [long] }, { ...look, hidden: new Set(["a"]) }).option.yAxis[0]!.name).toBe("");
  expect(intervalSummary({ x, y: [long] })[0]).toContain("95% interval 0 to 2");
});

it("steps the axis by its own power of ten when the range asks for exactly that", () => {
  const high = 50 / 1.16;
  const option = buildChartOption({ x: { id: "x", label: "x", unit: "", values: [1, 2] }, y: [{ id: "y", label: "y", unit: "u", values: [0, high], ci95: [[0, 0], [high, high]] }] }, opts);
  expect([option.yAxis[0]!.min, option.yAxis[0]!.max]).toEqual([-10, 50]);
});
