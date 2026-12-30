import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { UnitText } from "@bstudio/ui";
import type { Api } from "@bstudio/web-client";
import { artifactListMd, capabilities, preferences } from "../../../../tests/web/fixtures.ts";
import { useApi, useArtifactClient, useCapabilities } from "./providers.tsx";
import { cleanupApp, renderApp } from "./testdata/app.tsx";

afterEach(cleanupApp);

let api: Api;
let client: ReturnType<typeof useArtifactClient>;
function Probe() {
  api = useApi();
  client = useArtifactClient();
  return <UnitText value={1234567} unit="eV" />;
}

it("applies the number format preference", async () => {
  await renderApp(<Probe />, { "GET /api/v1/preferences": [{ status: 200, json: { ...preferences, numberFormat: "scientific" } }] });
  await expect.element(page.getByText("1.23457e+6 eV")).toBeVisible();
});

it("logs one entry for a lost context", async () => {
  await renderApp(<Probe />);
  document.body.dispatchEvent(new CustomEvent("bstudio:webgl", { bubbles: true, detail: { code: "lost" } }));
  const entries = api.log.entries().filter((e) => e.event === "client_webgl_lost");
  expect(entries).toHaveLength(1);
  expect(Object.keys(entries[0] ?? {}).sort()).toEqual(["code", "event", "level", "ts"]);
});

it("logs one entry for a rejected artifact and rejects pending rows on unmount", async () => {
  const artifact = artifactListMd.artifacts.find((a) => a.dtype !== null);
  if (!artifact) throw new Error("the md fixture has an array artifact");
  const path = `GET /api/v1/artifacts/${artifact.id}/data`;
  const app = await renderApp(<Probe />, { [path]: [{ status: 500 }, { status: 200, hang: true }] });
  const signal = new AbortController().signal;
  expect((await client.rows(artifact, 0, 1, signal)).ok).toBe(false);
  expect(api.log.entries().filter((e) => e.event === "client_artifact_rejected")).toHaveLength(1);
  const pending = client.rows(artifact, 0, 1, signal);
  app.unmount();
  await expect(pending).rejects.toBeDefined();
});

it("logs a new server version once and shows the banner", async () => {
  await renderApp(<Probe />, { "GET /api/v1/health/live": [{ status: 200, headers: { "x-app-version": "other" }, json: { status: "ok", checks: {}, diskFreeBytes: 1, integrityErrors: 0 } }] });
  await expect.element(page.getByText(/A new version is available/)).toBeVisible();
  await api.healthLive();
  expect(api.log.entries().filter((e) => e.event === "client_update_available")).toHaveLength(1);
});

function Queue() {
  const queue = useCapabilities().data?.queue;
  return <p>{queue ? `${queue.running} running, ${queue.queued} queued` : "loading"}</p>;
}

it("reads the queue again until it is empty", async () => {
  const busy = { ...capabilities, queue: { ...capabilities.queue, running: 0, queued: 1 } };
  const idle = { ...capabilities, queue: { ...capabilities.queue, running: 0, queued: 0 } };
  const app = await renderApp(<Queue />, { "GET /api/v1/capabilities": [{ status: 200, json: busy }, { status: 200, json: idle }] });
  await expect.element(page.getByText("0 running, 1 queued")).toBeVisible();
  await expect.element(page.getByText("0 running, 0 queued"), { timeout: 8000 }).toBeVisible();
  const reads = (await app.requests()).filter((r) => r.path === "/api/v1/capabilities").length;
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect((await app.requests()).filter((r) => r.path === "/api/v1/capabilities")).toHaveLength(reads);
});
