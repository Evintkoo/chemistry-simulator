import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { atomsFrame, controlMessage, endMessage, message } from "../../../../../../packages/web-client/src/testdata/liveFrame.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { useApi } from "../../../app/providers.tsx";
import { useLiveRun } from "./useLiveRun.ts";

afterEach(cleanupApp);

function Probe({ running }: { readonly running: boolean }) {
  const live = useLiveRun(useApi(), "a1", "md", running);
  return <output aria-label="live">{JSON.stringify([live.pictured, live.control, live.history.frames.length, live.watch])}</output>;
}

const stream = (...parts: Uint8Array[]) => ({ "GET /api/v1/attempts/a1/live": [{ status: 200, bytes: parts.flatMap((p) => [...p]) }] });

it("shows the pause and speed in force on the server, also after it resumed the run by itself", async () => {
  await renderApp(<Probe running />, stream(
    controlMessage({ live: true, paused: true, stepsPerSecond: 150 }), message(atomsFrame(1)),
    controlMessage({ live: true, paused: false, stepsPerSecond: 0 }), endMessage(),
  ));
  await expect.element(page.getByLabelText("live")).toHaveTextContent('[true,{"paused":false,"stepsPerSecond":0},1,"ended"]');
});

it("knows that a run has no live picture", async () => {
  await renderApp(<Probe running />, stream(controlMessage({ live: false, paused: false, stepsPerSecond: 0 }), endMessage()));
  await expect.element(page.getByLabelText("live")).toHaveTextContent('[false,{"paused":false,"stepsPerSecond":600},0,"ended"]');
});

it("watches nothing that is not running", async () => {
  const app = await renderApp(<Probe running={false} />);
  await expect.element(page.getByLabelText("live")).toHaveTextContent('[null,{"paused":false,"stepsPerSecond":600},0,null]');
  expect((await app.requests()).filter((r) => r.path === "/api/v1/attempts/a1/live")).toEqual([]);
});

function Pausing() {
  const run = useLiveRun(useApi(), "a1", "md", false);
  return <><button onClick={() => run.send({ type: "pause" })}>Pause</button><output aria-label="live">{JSON.stringify([run.control.paused, run.error?.code ?? null])}</output></>;
}

it("goes back to the pace in force when the change is refused, and stays quiet about a run that ended", async () => {
  const problem = (status: number, code: string) => ({ status, json: { type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: false, issues: [] } });
  await renderApp(<Pausing />, { "PUT /api/v1/attempts/a1/live-control": [problem(503, "unavailable"), problem(409, "conflict")] });
  await page.getByRole("button", { name: "Pause" }).click();
  await expect.element(page.getByLabelText("live")).toHaveTextContent('[false,"unavailable"]');
  await page.getByRole("button", { name: "Pause" }).click();
  await expect.element(page.getByLabelText("live")).toHaveTextContent("[true,null]");
});
