import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { health } from "../../../../tests/web/fixtures.ts";
import { WaitingPanel } from "../features/live/ui/WaitingPanel.tsx";
import { ENGINE_DOWN, EngineNotice } from "./engine.tsx";
import { cleanupApp, renderApp } from "./testdata/app.tsx";

afterEach(cleanupApp);

const beat = (engine: boolean) => ({ status: 200, json: { ...health, checks: { engine } } });
const waiting = <><EngineNotice /><WaitingPanel waiting={undefined} onFullSpeed={() => {}} onCancel={() => {}} /></>;
const turn = () => page.getByText("Waiting for a free slot. The run starts by itself.");

it("says in one sentence that the engine is not running, on the header and the waiting run, and takes it back", async () => {
  // Down for a few heartbeats, then back for good.
  await renderApp(waiting, { "GET /api/v1/health/live": [...Array(15).fill(beat(false)), beat(true)] });
  await expect.element(page.getByRole("status")).toHaveTextContent(ENGINE_DOWN);
  expect(page.getByText(ENGINE_DOWN).elements()).toHaveLength(2);
  expect(turn().query()).toBeNull();
  await expect.element(turn()).toBeVisible();
  expect(page.getByText(ENGINE_DOWN).query()).toBeNull();
});

it("says nothing about the engine when the server says nothing or cannot be reached", async () => {
  await renderApp(waiting, { "GET /api/v1/health/live": [...Array(15).fill(beat(false)), { status: 500 }] });
  await expect.element(page.getByText(ENGINE_DOWN).first()).toBeVisible();
  await expect.element(turn()).toBeVisible();
  expect(page.getByRole("status").query()).toBeNull();
});
