import { describe, expect, it } from "vitest";
import { controlStep, speedChoices, speedWords, startControl } from "./transport.ts";

describe("speedChoices", () => {
  it("offers slower, the default, faster and full speed, around the action's own default", () => {
    expect(speedChoices("md")).toEqual([
      { value: 150, label: "Slow" }, { value: 600, label: "Normal" }, { value: 2400, label: "Fast" }, { value: 0, label: "Max" },
    ]);
    expect(speedChoices("scf").map((c) => c.value)).toEqual([0.375, 1.5, 6, 0]);
  });

  it("says the speed in the action's own steps", () => {
    expect([speedWords("mc", 30), speedWords("scf", 1.5), speedWords("md", 0)]).toEqual(["30 sweeps per second", "1.5 iterations per second", "Full speed"]);
  });
});

describe("controlStep", () => {
  it("pauses, resumes and changes speed, each leaving the other as it was", () => {
    const start = startControl("relax");
    expect(start).toEqual({ paused: false, stepsPerSecond: 20 });
    const paused = controlStep(start, { type: "pause" });
    expect(paused).toEqual({ paused: true, stepsPerSecond: 20 });
    expect(controlStep(paused, { type: "speed", stepsPerSecond: 0 })).toEqual({ paused: true, stepsPerSecond: 0 });
    expect(controlStep(paused, { type: "resume" })).toEqual(start);
  });
});

it("paces an action it does not know as molecular dynamics", () => {
  expect(startControl("analyze")).toEqual(startControl("md"));
});
