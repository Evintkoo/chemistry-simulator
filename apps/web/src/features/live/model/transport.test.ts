import { describe, expect, it } from "vitest";
import { controlStep, speedChoices, startControl } from "./transport.ts";

describe("speedChoices", () => {
  it("offers slower, the default, faster and full speed in the action's own steps", () => {
    expect(speedChoices("md")).toEqual([
      { value: 150, label: "150 steps/s" }, { value: 600, label: "600 steps/s" },
      { value: 2400, label: "2400 steps/s" }, { value: 0, label: "Full speed" },
    ]);
    expect(speedChoices("scf").map((c) => c.value)).toEqual([0.375, 1.5, 6, 0]);
    expect(speedChoices("mc")[1]!.label).toBe("30 sweeps/s");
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
