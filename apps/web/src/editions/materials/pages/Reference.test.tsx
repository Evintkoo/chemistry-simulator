import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { capabilities, projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { Reference, referenceActions, ReferencePage } from "./Reference.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

it("shows the page with the loaded capabilities", async () => {
  await renderApp(<ReferencePage navigate={() => {}} />);
  await expect.element(page.getByRole("button", { name: "Start tutorial" })).toBeVisible();
});

it("does not navigate when the server is not reachable", async () => {
  const log = createClientLog({ level: "info", now: () => 0 });
  const api = createApi({ baseUrl: "http://127.0.0.1:9", fetchImpl: (i, o) => fetch(i, o), log, onServerVersion: () => {} });
  const visited: string[] = [];
  const r = await referenceActions(api, (to) => visited.push(to)).startTutorial();
  expect(r.ok ? "ok" : r.error.code).toBe("network");
  expect(visited).toEqual([]);
});

const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };

it("shows why the capabilities could not be read, and reads them again", async () => {
  await renderApp(<ReferencePage navigate={() => {}} />, { "GET /api/v1/capabilities": [{ status: 422, json: problem }] });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.element(page.getByRole("heading", { name: "Materials reference" })).toBeVisible();
});

it("starts the tutorial and goes to its designer, without a materials worker too", async () => {
  const pid = projectDetail.id;
  const routed = inRouter(<Reference />);
  await renderApp(routed.element, {
    "GET /api/v1/capabilities": [{ status: 200, json: { ...capabilities, editions: [] } }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    [`POST /api/v1/projects/${pid}/structures`]: [{ status: 201, json: structureRevision }],
    [`PUT /api/v1/projects/${pid}/draft`]: [{ status: 200, json: projectDraft }],
  });
  await page.getByRole("button", { name: "Start tutorial" }).click();
  await expect.poll(() => routed.history.location.pathname, { timeout: 20_000 }).toBe(`/materials/projects/${pid}/experiments/new`);
});
