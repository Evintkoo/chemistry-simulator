import { describe, expect, it } from "vitest";
import { controlStep, speedChoices, speedWords, startControl } from "./transport.ts";

describe("speedChoices", () => {
  it("offers slower, the default, faster and full speed, around the action's own default", () => {
    expect(speedChoices("md")).toEqual([
      { value: 150, label: "¼×" }, { value: 600, label: "1×" }, { value: 2400, label: "4×" }, { value: 0, label: "Full speed" },
    ]);
    expect(speedChoices("scf").map((c) => c.value)).toEqual([0.375, 1.5, 6, 0]);
  });

  it("says the speed in the action's own steps", () => {
    expect([speedWords("mc", 30), speedWords("scf", 1.5), speedWords("md", 0)]).toEqual(["30 sweeps/s", "1.5 iterations/s", "Full speed"]);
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
