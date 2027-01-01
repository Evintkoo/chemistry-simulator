import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { health } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../app/testdata/app.tsx";
import { AboutRoute } from "./About.tsx";

afterEach(cleanupApp);

it("lists every health check by name", async () => {
  await renderApp(<AboutRoute />, { "GET /api/v1/health/ready": [{ status: 503, headers: { "Content-Type": "application/json" }, json: { ...health, status: "unavailable" } }] });
  for (const [name, ok] of Object.entries(health.checks)) {
    await expect.element(page.getByText(`${name}: ${ok ? "passed" : "failed"}`)).toBeVisible();
  }
});

it("shows stale when the server is gone", async () => {
  const app = await renderApp(<AboutRoute />, { "GET /api/v1/health/ready": [{ status: 200, json: health }] });
  await expect.element(page.getByText("Live")).toBeVisible();
  await app.stop();
  await expect.element(page.getByText("Stale"), { timeout: 15000 }).toBeVisible();
});

it("names the commit it was built from", async () => {
  Object.assign(globalThis, { __APP_COMMIT__: "abc1234" });
  await renderApp(<AboutRoute />, { "GET /api/v1/health/ready": [{ status: 200, json: health }] });
  await expect.element(page.getByText("abc1234")).toBeVisible();
  delete (globalThis as { __APP_COMMIT__?: string }).__APP_COMMIT__;
});
