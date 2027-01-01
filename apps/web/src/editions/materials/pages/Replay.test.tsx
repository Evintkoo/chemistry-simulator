import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { RunStage, type StageParts } from "../../../features/live/ui/RunStage.tsx";
import { FramesReplay, RelaxReplay } from "./Replay.tsx";
import { artifacts, frames, list, run, speeds, thermo } from "./testdata/frames.ts";

afterEach(cleanupApp);

const base = `/api/v1/attempts/${attemptSucceeded.id}/artifacts`;
const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
// The page draws what the replay hands it; here only its words and its panel are looked at.
const show = (parts: { empty: string; panel?: React.ReactNode }) => <><p>{parts.empty}</p>{parts.panel}</>;

it("says so and offers a retry when the stored frames cannot be listed", async () => {
  const app = await renderApp(<FramesReplay run={attemptSucceeded} autoPlay={false} last={null} show={show} />,
    { [`GET ${base}`]: [{ status: 503, json: problem }] });
  await expect.element(page.getByText("The stored frames could not be read.", { exact: true })).toBeVisible();
  const before = (await sent(app, "GET", base)).length;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await sent(app, "GET", base)).length).toBeGreaterThan(before);
});

it("says so when a run stored no frames", async () => {
  await renderApp(<FramesReplay run={attemptSucceeded} autoPlay={false} last={null} show={show} />,
    { [`GET ${base}`]: [{ status: 200, json: { ...artifactListMd, artifacts: [] } }] });
  await expect.element(page.getByText("This run stored no frames.")).toBeVisible();
});

it("says so when a relaxation stored no final geometry", async () => {
  await renderApp(<RelaxReplay run={attemptSucceeded} autoPlay={false} last={null} show={show} />,
    { [`GET ${base}`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }] });
  await expect.element(page.getByText("This run stored no final geometry.")).toBeVisible();
});

const staged = (parts: StageParts) => <div style={{ width: 1000 }}><RunStage label="Replay" parts={parts} /></div>;

it("opens an ended run on its last frame, plays it from the start and saves a picture of it", async () => {
  const app = await renderApp(<FramesReplay run={run} autoPlay={false} last={null} show={staged} />, {
    [artifacts]: [{ status: 200, json: list }], ...thermo, ...speeds,
    ...frames,
  });
  const slider = page.getByRole("slider", { name: "Frame" });
  await expect.poll(() => app.container.textContent, { timeout: 20_000 }).toContain("Step200");
  await expect.element(slider).toHaveValue("2");
  await expect.poll(() => app.container.textContent, { timeout: 20_000 }).toContain("The colors span");
  const save = page.getByRole("button", { name: "Save picture" });
  await save.click();
  await page.getByRole("button", { name: "Play" }).click();
  await expect.element(slider).toHaveValue("2");
  await expect.element(page.getByRole("button", { name: "Play" })).toBeVisible();
}, 60_000);
