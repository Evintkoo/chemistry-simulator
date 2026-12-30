import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { projectDraft } from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { useApi } from "../../../app/providers.tsx";
import { useServerDraft } from "../application/useServerDraft.ts";
import { DraftStatus, LeaveGuard } from "./DraftStatus.tsx";

afterEach(cleanupApp);

const DRAFT = "/api/v1/projects/p/draft";
const clean = { ...projectDraft, structure: null, recipe: null };
const problem = (status: number, code: string) => ({ status, json: {
  type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: true, issues: [] } });

let used = 0;
function Panel() {
  const sync = useServerDraft(useApi(), "p");
  return (
    <>
      <button type="button" onClick={() => sync.edit("structure", { a: 1 })}>Edit</button>
      <DraftStatus sync={sync} onUseServer={() => { used += 1; sync.useServer(); }} />
    </>
  );
}

async function edited(routes: Routes) {
  const app = await renderApp(<Panel />, routes);
  await page.getByRole("button", { name: "Edit" }).click();
  return app;
}

it("offers both ways out of a conflict, and keeping mine sends the draft again", async () => {
  used = 0;
  const app = await edited({
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }],
    [`PUT ${DRAFT}`]: [problem(409, "conflict"), { status: 200, json: { ...clean, rowVersion: 8 } }],
  });
  await expect.element(page.getByText("The draft was changed elsewhere.")).toBeVisible();
  await page.getByRole("button", { name: "Keep mine" }).click();
  await expect.element(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await sent(app, "PUT", DRAFT)).toHaveLength(2);
  expect(used).toBe(0);
});

it("leaves the choice of the server draft to the page", async () => {
  used = 0;
  await edited({
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }],
    [`PUT ${DRAFT}`]: [problem(409, "conflict")],
  });
  await page.getByRole("button", { name: "Use server draft" }).click();
  await expect.element(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(used).toBe(1);
});

it("says when a draft could not be saved and retries it", async () => {
  const app = await edited({
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }],
    [`PUT ${DRAFT}`]: [problem(503, "unavailable"), { status: 200, json: { ...clean, rowVersion: 4 } }],
  });
  await expect.element(page.getByText("The draft could not be saved.")).toBeVisible();
  await page.getByRole("button", { name: "Retry saving" }).click();
  await expect.element(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await sent(app, "PUT", DRAFT)).toHaveLength(2);
});

it("guards nothing without a router", async () => {
  const view = await renderApp(<LeaveGuard sync={{
    state: { status: "saved", rowVersion: 0, structure: null, recipe: null, dirty: false, server: null },
    edit: () => {}, flush: () => {}, settled: async () => "saved", useServer: () => {}, keepMine: () => {},
  }} />);
  expect(view.container.querySelector('[role="alertdialog"]')).toBeNull();
});
