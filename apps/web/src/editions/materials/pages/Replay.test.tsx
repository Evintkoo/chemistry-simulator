import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { artifactListMd, artifactListRelax, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, rowsRoute, sent } from "../../../app/testdata/app.tsx";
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

const frame = { header: { seq: 0, kind: "atoms", step: 0, total: 1, arrays: [] }, arrays: {} } as never;
const kinds = (parts: StageParts) => <><p>{`stage:${parts.data?.kind ?? "none"}`}</p>{parts.readouts}{parts.panel}</>;

it("keeps the last live picture until the stored one is read", async () => {
  await renderApp(<><FramesReplay run={run} autoPlay={false} last={frame} show={kinds} /><RelaxReplay run={attemptSucceeded} autoPlay={false} last={frame} show={kinds} /></>,
    { [`GET ${base}`]: [{ status: 200, hang: true }] });
  await expect.poll(() => page.getByText("stage:frame").elements().length).toBe(2);
});

it("plays a Monte Carlo replay by itself from the start, and follows the slider", async () => {
  const app = await renderApp(<FramesReplay run={{ ...run, action: "mc" }} autoPlay last={null} show={staged} />,
    { [artifacts]: [{ status: 200, json: list }], ...thermo, ...speeds, ...frames });
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("Move");
  const slider = page.getByRole("slider", { name: "Frame" });
  await expect.element(slider, { timeout: 30_000 }).toHaveValue("2");
  (slider.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(slider).toHaveValue("1");
  await page.getByRole("button", { name: "Play" }).click();
  await expect.element(slider, { timeout: 30_000 }).toHaveValue("2");
}, 60_000);

it("goes to the frame of the place pressed on a chart", async () => {
  const app = await renderApp(<FramesReplay run={run} autoPlay={false} last={null} show={staged} />,
    { [artifacts]: [{ status: 200, json: list }], ...thermo, ...speeds, ...frames });
  await expect.poll(() => app.container.querySelector("svg[data-seek]"), { timeout: 30_000 }).not.toBeNull();
  const chart = app.container.querySelector<SVGSVGElement>("svg[data-seek]")!;
  const press = (place: number) => {
    const box = chart.getBoundingClientRect();
    chart.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + place * box.width }));
  };
  const slider = page.getByRole("slider", { name: "Frame" });
  press(0);
  await expect.element(slider).toHaveValue("0");
  press(1);
  await expect.element(slider).toHaveValue("2");
}, 60_000);

it("draws the final geometry of a relaxation and saves its picture, and reads a failed list again", async () => {
  const stored = { ...list, config: { ...list.config, structure: { cell: [4, 4, 4] } } };
  const named = (name: string) => artifactListRelax.artifacts.find((a) => a.name === name)!;
  const app = await renderApp(<RelaxReplay run={{ ...attemptSucceeded, action: "relax" }} autoPlay={false} last={null} show={staged} />, {
    [`GET ${base}`]: [{ status: 200, json: { ...artifactListRelax, config: { ...artifactListRelax.config, ...stored.config } } }],
    ...rowsRoute(named("relax_trace.bsar"), Float64Array.from({ length: 1500 }, (_, i) => i)),
    ...rowsRoute(named("ids.bsar"), Uint32Array.from([1, 2, 3, 4])),
    ...rowsRoute(named("positions.bsar"), Float64Array.from({ length: 12 }, (_, i) => i / 10)),
  });
  await expect.poll(() => app.container.querySelector("canvas"), { timeout: 30_000 }).not.toBeNull();
  await page.getByRole("button", { name: "Save picture" }).click();
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("Largest force");
  app.unmount();
  await cleanupApp();
  const failed = await renderApp(<RelaxReplay run={attemptSucceeded} autoPlay={false} last={null} show={show} />,
    { [`GET ${base}`]: [{ status: 422, json: { ...problem, status: 422, code: "unsupported" } }] });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await sent(failed, "GET", base)).length).toBeGreaterThan(1);
}, 60_000);

it("saves no picture without a stage", async () => {
  await renderApp(<FramesReplay run={run} autoPlay={false} last={null} show={(parts) => <>{parts.transport}</>} />,
    { [artifacts]: [{ status: 200, json: list }], ...thermo, ...speeds, ...frames });
  await page.getByRole("button", { name: "Save picture" }).click();
  await expect.element(page.getByRole("slider", { name: "Frame" })).toHaveValue("2");
}, 60_000);

it("stays where it is when the run stored curves and no steps to find a frame by", async () => {
  const noSteps = { ...list, artifacts: list.artifacts.filter((a) => a.name !== "steps.bsar") };
  const app = await renderApp(<FramesReplay run={run} autoPlay={false} last={frame} show={kinds} />,
    { [artifacts]: [{ status: 200, json: noSteps }], ...thermo, ...speeds });
  await expect.poll(() => app.container.querySelector("svg[data-seek]"), { timeout: 30_000 }).not.toBeNull();
  const chart = app.container.querySelector<SVGSVGElement>("svg[data-seek]")!;
  chart.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: chart.getBoundingClientRect().left }));
  await expect.element(page.getByText("stage:frame")).toBeVisible();
}, 60_000);
