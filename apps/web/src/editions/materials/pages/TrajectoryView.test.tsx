import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import type { Api } from "@bstudio/web-client";
import { useApi } from "../../../app/providers.tsx";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { frameArtifacts, frameFlow, TrajectoryView, usePlayback } from "./TrajectoryView.tsx";
import * as stored from "./testdata/frames.ts";
import { inRouter } from "./testdata/router.tsx";

afterEach(async () => {
  cleanup();
  await cleanupApp();
});

const artifacts = frameArtifacts(artifactListMd)!;

it("reads one row of positions, images and steps", () => {
  const flow = frameFlow(artifacts, 7);
  const replies = [
    { ok: true as const, value: Float64Array.from([1, 2, 3]) },
    { ok: true as const, value: Int32Array.from([0, 1, 0]) },
    { ok: true as const, value: Uint32Array.from([2560]) },
  ];
  expect([0, 1, 2].map((n) => flow(replies.slice(0, n)))).toEqual(
    [artifacts.positions, artifacts.images, artifacts.steps].map((a) => ({ effect: { call: "rows", args: [a, 7, 1] } })),
  );
  expect(flow(replies)).toEqual({ done: { positions: replies[0]!.value, images: replies[1]!.value, step: 2560 } });
  const error = { code: "integrity" as const, status: null, traceId: null, message: "integrity", recoverable: true, issues: [] };
  expect(flow([{ ok: false, error }])).toEqual({ error });
});

it("has no frames without the three arrays", () => {
  expect(frameArtifacts({ ...artifactListMd, artifacts: [] })).toBeNull();
});

it("stops playback when the document becomes hidden", async () => {
  const calls: string[] = [];
  let hidden = false;
  function Probe() {
    usePlayback({ playing: true, index: 0, count: 3, loaded: new Set(), onSeek: () => {}, onPause: () => calls.push("pause"),
      isHidden: () => hidden, intervalMs: 60_000 });
    return null;
  }
  render(<Probe />);
  await new Promise((resolve) => setTimeout(resolve, 0));
  document.dispatchEvent(new Event("visibilitychange"));
  hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  expect(calls).toEqual(["pause"]);
});

it("shows the error and no number when the server is not reachable", async () => {
  const { element } = inRouter(<TrajectoryView run={attemptSucceeded} />);
  const app = await renderApp(element);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(app.container.querySelector("[data-value]")).toBeNull();
});

it("offers to read a failed frame again", async () => {
  // The reader is a worker on the page's own origin, which holds no artifact here: every read fails and is logged.
  let api: Api | undefined;
  const Log = () => { api = useApi(); return null; };
  const failed = () => api!.log.entries().filter((e) => e.event === "client_artifact_rejected").length;
  const { element } = inRouter(<><Log /><TrajectoryView run={attemptSucceeded} /></>);
  await renderApp(element, {
    [`GET /api/v1/attempts/${attemptSucceeded.id}/artifacts`]: [{ status: 200, json: artifactListMd }],
  });
  const retry = page.getByRole("button", { name: "Retry" });
  await expect.element(retry).toBeVisible();
  const before = failed();
  await retry.click();
  await expect.poll(failed).toBeGreaterThan(before);
});

it("steps through the stored frames, measures two atoms and saves the table and a picture", async () => {
  let api: Api | undefined;
  const Log = () => { api = useApi(); return null; };
  const exported = () => api!.log.entries().filter((e) => e.event === "client_figure_exported").length;
  const { element, history } = inRouter(<><Log /><div style={{ width: 1000 }}><TrajectoryView run={stored.run} /></div></>);
  const app = await renderApp(element, { [stored.artifacts]: [{ status: 200, json: stored.list }], ...stored.frames });
  const value = (id: string) => app.container.querySelector(`[data-testid="${id}"]`)?.getAttribute("data-value");
  await expect.poll(() => value("frame_step"), { timeout: 30_000 }).toBe("0");
  await page.getByRole("button", { name: "Play" }).click();
  await expect.poll(() => value("frame_step"), { timeout: 30_000 }).toBe("200");
  await expect.element(page.getByRole("button", { name: "Play" })).toBeVisible();
  // Play again starts from the first frame.
  await page.getByRole("button", { name: "Play" }).click();
  await expect.poll(() => value("frame_step"), { timeout: 30_000 }).toBe("200");
  await expect.element(page.getByRole("button", { name: "Play" })).toBeVisible();
  const slider = page.getByRole("slider");
  (slider.element() as HTMLElement).focus();
  await userEvent.keyboard("{Home}{ArrowRight}");
  await expect.poll(() => value("frame_time"), { timeout: 20_000 }).toBe("0.2");
  await userEvent.fill(page.getByRole("textbox", { name: "First atom" }), "1");
  await expect.poll(() => app.container.textContent).toContain("Atom 1 is chosen");
  await userEvent.fill(page.getByRole("textbox", { name: "Second atom" }), "4");
  await expect.poll(() => app.container.textContent).toContain("From atom 1 to atom 4");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Distance mode" }), "minimum_image");
  await page.getByRole("checkbox", { name: "Show atoms leaving the box" }).click();
  await expect.poll(() => history.location.search).toContain("unwrap");
  await page.getByRole("checkbox", { name: "Show atoms leaving the box" }).click();
  await page.getByRole("button", { name: /CSV/ }).click();
  await expect.poll(exported).toBe(1);
  await page.getByRole("button", { name: "Save frame picture" }).click();
  await expect.poll(exported, { timeout: 30_000 }).toBe(2);
}, 120_000);

it("counts the moves of a Monte Carlo run, which has no time", async () => {
  const { element } = inRouter(<TrajectoryView run={{ ...stored.run, action: "mc" }} />, "/?frame=2");
  const app = await renderApp(element, { [stored.artifacts]: [{ status: 200, json: stored.list }], ...stored.frames });
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("Move200");
  expect(app.container.querySelector('[data-testid="frame_time"]')).toBeNull();
});

it("says so when the run stored no frames", async () => {
  const { element } = inRouter(<TrajectoryView run={stored.run} />);
  await renderApp(element, { [stored.artifacts]: [{ status: 200, json: { ...stored.list, artifacts: [] } }] });
  await expect.element(page.getByText("This run has no stored frames.")).toBeVisible();
});

it("reads a stored run that names its species, and says little about its units", async () => {
  expect(frameArtifacts({ ...stored.list, artifacts: stored.list.artifacts.map((a) => ({ ...a, shape: null })) })).toBeNull();
  const config = stored.list.config as { structure: object };
  const bare = { ...stored.list, config: { ...config, structure: { ...config.structure, species: undefined } },
    manifest: { ...stored.list.manifest, summary: { cell_x: { value: 4, units: "sigma" }, cell_y: { value: 4, units: "sigma" }, cell_z: { value: 4, units: "sigma" } } } };
  const { element } = inRouter(<div style={{ width: 1000 }}><TrajectoryView run={{ ...stored.run, validity: "partial" }} /></div>);
  const app = await renderApp(element, { [stored.artifacts]: [{ status: 200, json: bare }], ...stored.frames });
  await expect.poll(() => app.container.textContent, { timeout: 30_000 }).toContain("Partial: the run did not finish");
  expect(app.container.querySelector('[data-testid="frame_time"]')).toBeNull();
}, 60_000);

it("drops the read of a frame that is no longer wanted", async () => {
  const { element, history } = inRouter(<div style={{ width: 1000 }}><TrajectoryView run={stored.run} /></div>);
  const app = await renderApp(element, {
    [stored.artifacts]: [{ status: 200, json: stored.list }], ...stored.frames,
    // The positions of the first frame come, the next read never answers.
    [`GET /api/v1/artifacts/${stored.files.positions.id}/data`]: [
      stored.frames[`GET /api/v1/artifacts/${stored.files.positions.id}/data`]![0]!, { status: 200, hang: true }],
  });
  await expect.poll(() => app.container.querySelector('[data-testid="frame_step"]'), { timeout: 30_000 }).not.toBeNull();
  const slider = page.getByRole("slider").element() as HTMLElement;
  slider.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => app.container.textContent).toContain("Loading frame");
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => history.location.search).toContain("frame=2");
}, 60_000);

it("reads a failed artifact list again", async () => {
  const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const { element } = inRouter(<TrajectoryView run={stored.run} />);
  const app = await renderApp(element, { [stored.artifacts]: [{ status: 422, json: problem }] });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await app.requests()).filter((r) => r.path.endsWith("/artifacts")).length).toBeGreaterThan(1);
});

it("pauses a playing run where it is", async () => {
  const { element } = inRouter(<div style={{ width: 1000 }}><TrajectoryView run={stored.run} /></div>);
  const app = await renderApp(element, {
    [stored.artifacts]: [{ status: 200, json: stored.list }], ...stored.frames,
    [`GET /api/v1/artifacts/${stored.files.positions.id}/data`]: [
      stored.frames[`GET /api/v1/artifacts/${stored.files.positions.id}/data`]![0]!, { status: 200, hang: true }],
  });
  await expect.poll(() => app.container.querySelector('[data-testid="frame_step"]'), { timeout: 30_000 }).not.toBeNull();
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect.element(page.getByRole("button", { name: "Play" })).toBeVisible();
}, 60_000);
