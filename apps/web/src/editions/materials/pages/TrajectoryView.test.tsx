import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import type { Api } from "@bstudio/web-client";
import { useApi } from "../../../app/providers.tsx";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { frameArtifacts, frameFlow, TrajectoryView, usePlayback } from "./TrajectoryView.tsx";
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
