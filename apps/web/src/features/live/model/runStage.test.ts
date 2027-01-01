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
  it("answers whether the result is good in the words of the specification", () => {
    expect(verdictOf("succeeded", "accepted", null)).toEqual({ validity: "accepted", title: "Passed every check", next: "" });
    expect(verdictOf("cancelled", "partial", null))
      .toEqual({ validity: "partial", title: "Stopped early", next: "Only what was stored before the stop is shown." });
    expect(verdictOf("nonconverged", "partial", null, "scf"))
      .toMatchObject({ validity: "nonconverged", title: "The electrons did not settle", next: "Try more iterations or damping." });
    expect(verdictOf("nonconverged", "partial", null, "relax").title).toBe("The atoms did not settle");
    expect(verdictOf("succeeded", "partial", null).title).toBe("Use with care");
  });

  it("gives a failure in plain words and keeps the code apart", () => {
    expect(verdictOf("failed", null, "resource_limit"))
      .toEqual({ validity: "unavailable", title: "The run failed: it needed more memory or time than allowed", next: "", code: "resource_limit" });
    expect(verdictOf("failed", null, "something_new").title).toBe("The run failed: something went wrong while calculating");
  });

  it("gives no verdict to a run that has not ended", () => {
    expect(verdictOf("running", null, null).title).toBe("No verdict until the run ends");
  });
});

it("says what to do about an interrupted run and about results that did not pass", () => {
  expect(verdictOf("interrupted", null, null)).toMatchObject({ title: "Stopped early" });
  expect(verdictOf("succeeded", "invalid", null)).toMatchObject({ title: "Do not use" });
  expect(verdictOf("succeeded", "partial", null)).toMatchObject({ title: "Use with care" });
});
