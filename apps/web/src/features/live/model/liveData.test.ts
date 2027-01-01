import { describe, expect, it } from "vitest";
import { appendFrame, emptyHistory, historyTable, progressTiles, tiles, type FrameFacts } from "./liveData.ts";

const md = (seq: number, step: number): FrameFacts => ({
  seq, kind: "atoms", action: "md", step, total: 1000, time: step * 0.002,
  values: { temperature: 1.2, potential: -5, kinetic: 2, total: -3 },
});

describe("live history", () => {
  it("keeps one point per new frame and starts over when the steps go back", () => {
    let history = appendFrame(emptyHistory, md(1, 0));
    history = appendFrame(history, md(2, 10));
    expect(appendFrame(history, md(2, 10))).toBe(history);
    expect(history.frames.map((f) => f.step)).toEqual([0, 10]);
    expect(appendFrame(history, md(1, 5)).frames.map((f) => f.step)).toEqual([5]);
  });

  it("stays bounded and keeps the first and the newest point", () => {
    let history = emptyHistory;
    for (let step = 0; step < 5000; step++) history = appendFrame(history, md(step + 1, step));
    expect(history.frames.length).toBeLessThanOrEqual(600);
    expect(history.frames[0]!.step).toBe(0);
    expect(history.frames.at(-1)!.step).toBe(4999);
  });

  it("makes a chart table of the named values, with units and gaps", () => {
    const history = appendFrame(appendFrame(emptyHistory, md(1, 0)), { ...md(2, 10), values: { total: -2 } });
    expect(historyTable(history, ["total", "temperature"])).toEqual({
      x: { id: "step", label: "Step", unit: "", values: [0, 10] },
      y: [
        { id: "total", label: "Total energy", unit: "ε", values: [-3, -2] },
        { id: "temperature", label: "Temperature", unit: "ε/kB", values: [1.2, null] },
      ],
    });
  });
});

describe("tiles", () => {
  it("shows step, time, temperature and energy of a molecular dynamics frame", () => {
    expect(tiles(md(1, 500))).toEqual([
      { id: "step", label: "Step", value: 500, unit: "of 1000" },
      { id: "time", label: "Time", value: 1, unit: "τ" },
      { id: "temperature", label: "Temperature", value: 1.2, unit: "ε/kB" },
      { id: "total", label: "Total energy", value: -3, unit: "ε" },
    ]);
  });

  it("names each action's own quantities", () => {
    const at = (action: string, kind: "atoms" | "density", values: Record<string, number>) =>
      tiles({ seq: 1, kind, action, step: 3, total: 50, values }).map((t) => t.label);
    expect(at("mc", "atoms", { potential: -1, temperature: 1, acceptance: 0.4 }))
      .toEqual(["Sweep", "Temperature", "Potential energy", "Moves accepted"]);
    expect(at("relax", "atoms", { potential: -1, max_force: 0.1 })).toEqual(["Step", "Potential energy", "Largest force"]);
    expect(at("scf", "density", { e_total: -74.9, delta_e: 1e-3, residual: 0.02 }))
      .toEqual(["Iteration", "Total energy", "Change from the last", "Residual"]);
  });
});

it("names the step of an action it does not know, and shows no numbers for it", () => {
  expect(tiles({ seq: 1, kind: "atoms", action: "analyze", step: 3, total: null, values: { total: 1 } }))
    .toEqual([{ id: "step", label: "Step", value: 3, unit: "" }]);
  expect(progressTiles("analyze", null)).toEqual([]);
  expect(progressTiles("analyze", { step: 2, total: null })).toEqual([{ id: "step", label: "Step", value: 2, unit: "" }]);
  expect(progressTiles("mc", { step: 2, total: 9 })).toEqual([{ id: "step", label: "Sweep", value: 2, unit: "of 9" }]);
});
