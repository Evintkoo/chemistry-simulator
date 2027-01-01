import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { WaitingFor } from "@bstudio/contracts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { ENGINE_DOWN, EngineContext } from "../../../app/engine.tsx";
import { WaitingPanel } from "./WaitingPanel.tsx";

afterEach(cleanup);

const waiting: WaitingFor = { attemptId: "a9", jobId: "j9", projectId: "p9", projectName: "Crystal melting into a liquid",
  edition: "materials", action: "md", state: "running", paused: true };

it("says which run holds the slot, links to it and offers both ways out", async () => {
  const pressed: string[] = [];
  renderThemed(<WaitingPanel waiting={waiting} onFullSpeed={() => pressed.push("full")} onCancel={() => pressed.push("cancel")} />);
  await expect.element(page.getByText("Waiting for: Crystal melting into a liquid, paused")).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Open that run" })).toHaveAttribute("href", "/materials/runs/a9");
  await page.getByRole("button", { name: "Let it finish at full speed" }).click();
  await page.getByRole("button", { name: "Stop that run" }).click();
  expect(pressed).toEqual(["full", "cancel"]);
});

it("says only that it waits when the server names no run", async () => {
  renderThemed(<WaitingPanel waiting={undefined} onFullSpeed={() => {}} onCancel={() => {}} />);
  await expect.element(page.getByText("Waiting for a free slot. The run starts by itself.")).toBeVisible();
  expect(page.getByRole("button").query()).toBeNull();
});

it("does not call a running run paused", async () => {
  renderThemed(<WaitingPanel waiting={{ ...waiting, paused: false }} onFullSpeed={() => {}} onCancel={() => {}} />);
  await expect.element(page.getByText("Waiting for: Crystal melting into a liquid", { exact: true })).toBeVisible();
});

it("says the engine is not running instead of naming a run that nothing can end", async () => {
  renderThemed(<EngineContext.Provider value><WaitingPanel waiting={waiting} onFullSpeed={() => {}} onCancel={() => {}} /></EngineContext.Provider>);
  await expect.element(page.getByText(ENGINE_DOWN)).toBeVisible();
  expect(page.getByRole("button").query()).toBeNull();
});
