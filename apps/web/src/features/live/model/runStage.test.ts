import { describe, expect, it } from "vitest";
import { replayStartsItself, stagePhase, verdictOf, type StageInput } from "./runStage.ts";

const input = (over: Partial<StageInput> = {}): StageInput =>
  ({ state: "running", framesSeen: 3, paused: false, ...over });

describe("stagePhase", () => {
  it("waits until the first frame, then is live or paused", () => {
    expect(stagePhase(input({ state: "queued", framesSeen: 0 }))).toBe("queued");
    expect(stagePhase(input({ state: "starting", framesSeen: 0 }))).toBe("starting");
    expect(stagePhase(input({ framesSeen: 0 }))).toBe("starting");
    expect(stagePhase(input())).toBe("live");
    expect(stagePhase(input({ paused: true }))).toBe("paused");
  });

  it("says a run without a live picture is running, not starting", () => {
    expect(stagePhase(input({ framesSeen: 0, pictured: false }))).toBe("working");
    expect(stagePhase(input({ state: "queued", framesSeen: 0, pictured: false }))).toBe("queued");
    expect(stagePhase(input({ framesSeen: 0, pictured: true }))).toBe("starting");
  });

  it("says when the run is ending, and replays every run that stored something", () => {
    expect(stagePhase(input({ state: "cancelling" }))).toBe("ending");
    expect(stagePhase(input({ state: "finalizing" }))).toBe("ending");
    for (const state of ["succeeded", "nonconverged", "cancelled"] as const) {
      expect(stagePhase(input({ state }))).toBe("replay");
    }
    expect(stagePhase(input({ state: "failed" }))).toBe("failed");
    expect(stagePhase(input({ state: "interrupted" }))).toBe("failed");
  });
});

it("starts a replay by itself only when there was nothing worth watching live", () => {
  expect(replayStartsItself({ firstFrameAt: null, lastFrameAt: null })).toBe(true);
  expect(replayStartsItself({ firstFrameAt: 1000, lastFrameAt: 2500 })).toBe(true);
  expect(replayStartsItself({ firstFrameAt: 1000, lastFrameAt: 9000 })).toBe(false);
});

describe("verdictOf", () => {
  it("answers whether the result is good in plain words", () => {
    expect(verdictOf("succeeded", "accepted", null)).toMatchObject({ validity: "accepted", title: "Passed every check" });
    expect(verdictOf("succeeded", "partial", null).title).toBe("Use with care");
    expect(verdictOf("nonconverged", "partial", null)).toMatchObject({ validity: "nonconverged", title: "Did not converge" });
    expect(verdictOf("cancelled", "partial", null).title).toBe("Stopped early");
    expect(verdictOf("failed", null, "worker_crashed")).toMatchObject({ validity: "unavailable", title: "The run failed" });
    expect(verdictOf("failed", null, "worker_crashed").next).toContain("worker_crashed");
  });

  it("gives no verdict to a run that has not ended", () => {
    expect(verdictOf("running", null, null).title).toBe("No verdict until the run ends");
  });
});
