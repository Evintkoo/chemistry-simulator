import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import type { LiveRun } from "../application/useLiveRun.ts";
import { emptyHistory } from "../model/liveData.ts";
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
