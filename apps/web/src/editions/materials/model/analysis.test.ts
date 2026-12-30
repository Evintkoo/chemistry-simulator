import { expect, it } from "vitest";
import type { AttemptSnapshot, ResultManifest, SeriesTable } from "@bstudio/contracts";
import { attemptRunning, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { analysisDefinition, analysisState, diffusionText } from "./analysis.ts";

const table: SeriesTable = { x: { id: "r", label: "r", unit: "sigma", values: [1] }, y: [] };
const scalar = (value: number) => ({ value, units: "sigma^2/tau" });

it("panel state: none, running, failed with its code, ready", () => {
  const failed: AttemptSnapshot = { ...attemptSucceeded, state: "failed", errorCode: "non_finite" };
  expect(analysisState(null, null)).toEqual({ kind: "not_computed" });
  expect(analysisState(attemptRunning, null)).toEqual({ kind: "running", attemptId: attemptRunning.id });
  expect(analysisState(failed, null)).toEqual({ kind: "failed", code: "non_finite" });
  expect(analysisState({ ...failed, state: "interrupted", errorCode: null }, null)).toEqual({ kind: "failed", code: "interrupted" });
  expect(analysisState(attemptSucceeded, null)).toEqual({ kind: "running", attemptId: attemptSucceeded.id });
  expect(analysisState(attemptSucceeded, table)).toEqual({ kind: "ready", value: table });
});

it("builds the rdf and msd definitions", () => {
  expect(analysisDefinition("rdf", [10, 20, 40], 160)).toEqual({ kind: "rdf", bins: 200, r_max: 5 });
  expect(analysisDefinition("msd", [10, 20, 40], 160)).toEqual({ kind: "msd", max_lag_frames: 80 });
  expect(analysisDefinition("msd", [10, 20, 40], 161)).toEqual({ kind: "msd", max_lag_frames: 80 });
});

it("returns the four diffusion scalars", () => {
  const summary = { diffusion: scalar(2), diffusion_stderr: scalar(0.1), diffusion_ci_low: scalar(1.7), diffusion_ci_high: scalar(2.3) };
  expect(diffusionText(summary as unknown as ResultManifest["summary"], [])).toEqual({ value: 2, stderr: 0.1, lo: 1.7, hi: 2.3 });
});

it("reads the reason from the limitation", () => {
  const none = {} as ResultManifest["summary"];
  expect(diffusionText(none, ["generic reduced LJ model", "diffusion_unavailable: too_few_frames"]))
    .toEqual({ reason: "fewer than 100 frames or a fit window under 10 lags" });
  expect(diffusionText(none, ["diffusion_unavailable: new_reason"])).toEqual({ reason: "new_reason" });
  expect(diffusionText(none, [])).toEqual({ reason: "the analysis reported no diffusion value" });
});
