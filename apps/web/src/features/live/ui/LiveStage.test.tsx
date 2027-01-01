import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import type { LiveRun } from "../application/useLiveRun.ts";
import { appendFrame, emptyHistory } from "../model/liveData.ts";
import { LiveStage } from "./LiveStage.tsx";

afterEach(cleanup);

const running = { ...attemptSucceeded, state: "running" as const, action: "md", progress: { step: 400, total: 1000 } };
const monitor = { canCancel: true, denyReason: null } as MonitorProps;
const live: LiveRun = {
  frame: null, history: emptyHistory, watch: "live", seen: { firstFrameAt: null, lastFrameAt: null }, pictured: true,
  control: { paused: false, stepsPerSecond: 600 }, error: null, send: () => {},
};
const stage = (over: Partial<LiveRun>, phase: Parameters<typeof LiveStage>[0]["phase"] = "live") => renderThemed(
  <LiveStage label="Run" snapshot={running} phase={phase} live={{ ...live, ...over }} monitor={monitor} onCancel={() => {}} />,
);

it("says that a lost stream is reconnecting instead of claiming a live picture", async () => {
  stage({ watch: "reconnecting" });
  await expect.element(page.getByRole("status")).toHaveTextContent("Reconnecting…");
  expect(page.getByText("Live preview").query()).toBeNull();
});

it("offers Play and the chosen speed for a run that is held", async () => {
  stage({ control: { paused: true, stepsPerSecond: 0 } }, "paused");
  await expect.element(page.getByRole("button", { name: "Play" })).toBeVisible();
  await expect.element(page.getByRole("radio", { name: "Max" })).toBeChecked();
});

it("shows the progress of a run without a live picture and no pacing controls", async () => {
  stage({ pictured: false }, "working");
  await expect.element(page.getByRole("status")).toHaveTextContent("Running");
  await expect.element(page.getByRole("status")).toHaveAttribute("data-state", "running");
  await expect.element(page.getByRole("group", { name: "Step" })).toHaveTextContent("Step400of 1000");
  await expect.element(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  expect(page.getByRole("button", { name: "Pause" }).query()).toBeNull();
  expect(page.getByRole("radiogroup", { name: "Speed" }).query()).toBeNull();
});

it("keeps a place for the verdict and the numbers over the charts while the run goes on", () => {
  const view = stage({});
  const [results, below] = ["Result and numbers", "Charts and notes"].map((name) => view.container.querySelector(`[aria-label="${name}"]`)!);
  expect([...results.querySelectorAll("h2, h3")].map((h) => h.textContent)).toEqual(["Result", "Key numbers"]);
  expect([...below.querySelectorAll("h2, h3")].map((h) => h.textContent)).toEqual(["Charts", "What you are seeing"]);
  expect(below.lastElementChild!.textContent).toContain("Reduced units");
});

it("takes the progress from the newest frame, charts nothing it does not know and says when the stream has ended", async () => {
  const history = appendFrame(emptyHistory, { seq: 1, kind: "atoms", action: "md", step: 250, total: 1000, values: { total: -1, temperature: 1 } });
  const sent: unknown[] = [];
  const view = renderThemed(
    <LiveStage label="Run" snapshot={{ ...running, action: "analyze", progress: null, edition: "quantum" }} phase="live"
      live={{ ...live, history, watch: "ended", send: (e) => sent.push(e) }} monitor={{ ...monitor, denyReason: "Server not reachable" }} onCancel={() => {}} />,
  );
  await expect.element(page.getByRole("status")).toHaveTextContent("Storing the results");
  await expect.element(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0.25");
  expect(view.container.querySelectorAll(".live-chart")).toHaveLength(0);
  await expect.element(page.getByText("Server not reachable")).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  expect(sent).toEqual([{ type: "pause" }]);
});

it("knows no progress for a run that reports none, and resumes a held one", async () => {
  const sent: unknown[] = [];
  renderThemed(<LiveStage label="Run" snapshot={{ ...running, progress: null }} phase="paused"
    live={{ ...live, control: { paused: true, stepsPerSecond: 600 }, send: (e) => sent.push(e) }} monitor={monitor} onCancel={() => {}} />);
  await page.getByRole("button", { name: "Play" }).click();
  expect(sent).toEqual([{ type: "resume" }]);
  expect(page.getByRole("progressbar").query()?.getAttribute("aria-valuenow") ?? null).toBeNull();
});

it("says under the progress that the server is away", async () => {
  renderThemed(<LiveStage label="Run" snapshot={running} phase="working" live={{ ...live, pictured: false }}
    monitor={{ ...monitor, denyReason: "Server not reachable" }} onCancel={() => {}} />);
  await expect.element(page.getByText("Server not reachable")).toBeVisible();
});
