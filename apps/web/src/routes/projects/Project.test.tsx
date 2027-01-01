import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { jobList, jobResponse, projectDetail } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { ProjectRoute } from "./Project.tsx";

afterEach(cleanupApp);

const path = `/api/v1/projects/${projectDetail.id}`;

it("shows the project and duplicates it from the header", async () => {
  const app = await renderApp(<ProjectRoute projectId={projectDetail.id} hasEditionPages onNavigate={() => {}} />, {
    [`GET ${path}`]: [{ status: 200, json: projectDetail }],
    "GET /api/v1/jobs": [{ status: 200, json: jobList }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
  });
  await expect.element(page.getByRole("heading", { level: 1, name: projectDetail.name })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: `Actions for ${projectDetail.name}` }));
  await userEvent.click(page.getByRole("button", { name: "Duplicate" }));
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/projects")).length).toBe(1);
  expect((await sent(app, "POST", "/api/v1/projects"))[0]).toMatchObject({
    body: { name: `${projectDetail.name} copy`, edition: projectDetail.edition, duplicateOf: projectDetail.id },
  });
});

it("cancels, retries and resumes runs, opens one, and leaves after deleting", async () => {
  const base = jobList.items[0]!;
  const run = (id: string, state: "running" | "failed" | "cancelled") =>
    ({ ...base, attempt: { ...base.attempt, id: `0190f000-0000-7000-8000-0000000000${id}`, state, action: "md" } });
  const running = run("aa", "running");
  const failed = run("bb", "failed");
  const cancelled = run("cc", "cancelled");
  const reply = { status: 202, json: jobResponse };
  const went: string[] = [];
  const app = await renderApp(<ProjectRoute projectId={projectDetail.id} hasEditionPages={false} onNavigate={(to) => went.push(to)} />, {
    [`GET ${path}`]: [{ status: 200, json: projectDetail }],
    "GET /api/v1/jobs": [{ status: 200, json: { items: [running, failed, cancelled], nextCursor: null } }],
    [`POST /api/v1/attempts/${running.attempt.id}/cancel`]: [{ status: 202, json: running.attempt }],
    [`POST /api/v1/attempts/${failed.attempt.id}/retry`]: [reply],
    [`POST /api/v1/attempts/${cancelled.attempt.id}/resume`]: [reply],
    [`DELETE ${path}`]: [{ status: 204 }],
  });
  const posted = (aid: string, what: string) => expect.poll(async () => (await sent(app, "POST", `/api/v1/attempts/${aid}/${what}`)).length).toBe(1);
  await userEvent.click(page.getByRole("button", { name: "Open" }).first());
  await userEvent.click(page.getByRole("button", { name: "Stop" }));
  await posted(running.attempt.id, "cancel");
  await userEvent.click(page.getByRole("button", { name: "Run again" }).first());
  await posted(failed.attempt.id, "retry");
  await userEvent.click(page.getByRole("button", { name: "Continue" }));
  await posted(cancelled.attempt.id, "resume");
  await userEvent.click(page.getByRole("button", { name: `Actions for ${projectDetail.name}` }));
  await userEvent.click(page.getByRole("button", { name: "Delete" }));
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Delete" }));
  await expect.poll(() => went).toEqual([
    `/${projectDetail.edition}/runs/${running.attempt.id}`, "/simulations",
  ]);
});

it("keeps the records behind History and renames with If-Match", async () => {
  const app = await renderApp(<ProjectRoute projectId={projectDetail.id} hasEditionPages onNavigate={() => {}} />, {
    [`GET ${path}`]: [{ status: 200, json: projectDetail }],
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    [`PATCH ${path}`]: [{ status: 200, json: projectDetail }],
  });
  const actions = page.getByRole("button", { name: `Actions for ${projectDetail.name}` });
  await expect.element(page.getByText("Not run yet")).toBeVisible();
  expect(app.container.textContent).not.toContain("Setups");
  await userEvent.click(actions);
  await userEvent.click(page.getByRole("button", { name: "History" }));
  await expect.element(page.getByRole("heading", { name: "Setups" })).toBeVisible();
  await userEvent.click(actions);
  await userEvent.click(page.getByRole("button", { name: "Rename" }));
  await userEvent.fill(page.getByRole("textbox", { name: "Simulation name" }), "Hot");
  await userEvent.click(page.getByRole("button", { name: "Save" }));
  await expect.poll(async () => (await sent(app, "PATCH", path))[0]).toMatchObject({ body: { name: "Hot" }, headers: { "if-match": String(projectDetail.rowVersion) } });
});

it("archives, unarchives, ignores an empty name and closes its sheets without acting", async () => {
  const archived = { ...projectDetail, archivedAt: "2026-12-30T00:00:00Z", edition: "quantum" as const };
  const app = await renderApp(<ProjectRoute projectId={projectDetail.id} hasEditionPages onNavigate={() => {}} />, {
    [`GET ${path}`]: [{ status: 200, json: archived }],
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    [`PATCH ${path}`]: [{ status: 200, json: archived }],
  });
  await expect.element(page.getByRole("link", { name: "Molecule" })).toBeVisible();
  const menu = async (entry: string) => {
    await userEvent.click(page.getByRole("button", { name: `Actions for ${projectDetail.name}` }));
    await userEvent.click(page.getByRole("button", { name: entry }));
  };
  await menu("Unarchive");
  await expect.poll(async () => (await sent(app, "PATCH", path)).length).toBe(1);
  await menu("History");
  await menu("Hide history");
  expect(page.getByRole("heading", { name: "Setups" }).query()).toBeNull();
  await menu("Rename");
  await userEvent.fill(page.getByRole("textbox", { name: "Simulation name" }), " ");
  await userEvent.click(page.getByRole("button", { name: "Save" }));
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Close" }));
  await menu("Delete");
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Close" }));
  expect((await app.requests()).filter((r) => r.method !== "GET")).toHaveLength(1);
});

it("reads older runs when asked", async () => {
  const app = await renderApp(<ProjectRoute projectId={projectDetail.id} hasEditionPages onNavigate={() => {}} />, {
    [`GET ${path}`]: [{ status: 200, json: projectDetail }],
    "GET /api/v1/jobs?cursor=": [{ status: 200, json: { ...jobList, nextCursor: "c2" } }],
    "GET /api/v1/jobs?cursor=c2": [{ status: 200, json: { items: [], nextCursor: null } }],
  });
  await userEvent.click(page.getByRole("button", { name: "Show older runs" }));
  await expect.poll(async () => (await sent(app, "GET", "/api/v1/jobs")).length).toBeGreaterThan(1);
});
