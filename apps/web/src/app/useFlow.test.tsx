import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptRunning } from "../../../../tests/web/fixtures.ts";
import type { Flow } from "./flow.ts";
import { cleanupApp, renderApp } from "./testdata/app.tsx";
import { useFlow } from "./useFlow.ts";

afterEach(cleanupApp);

const read: Flow<string> = (replies) => {
  const reply = replies[0];
  if (!reply) return { effect: { call: "getAttempt", args: ["a"] } };
  return reply.ok ? { done: "read" } : { error: reply.error };
};
function Probe() {
  const s = useFlow(read);
  return <p>{s.state === "error" ? s.error.code : s.state === "ready" ? s.value : s.state}</p>;
}

it("goes from loading to ready", async () => {
  await renderApp(<Probe />, { "GET /api/v1/attempts/a": [{ status: 200, json: attemptRunning }] });
  await expect.element(page.getByText("read")).toBeVisible();
});

it("shows the error", async () => {
  const problem = { type: "about:blank", title: "t", status: 404, code: "not_found", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  await renderApp(<Probe />, { "GET /api/v1/attempts/a": [{ status: 404, json: problem }] });
  await expect.element(page.getByText("not_found")).toBeVisible();
});

it("aborts on unmount without an unhandled rejection", async () => {
  const app = await renderApp(<Probe />, { "GET /api/v1/attempts/a": [{ status: 200, hang: true }] });
  await expect.element(page.getByText("loading")).toBeVisible();
  await expect.poll(async () => (await app.requests()).some((r) => r.path === "/api/v1/attempts/a")).toBe(true);
  app.unmount();
});
