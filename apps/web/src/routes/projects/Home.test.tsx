import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { ok } from "@bstudio/domain-core";
import { projectDetail, projectList } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { moduleWith } from "../../app/testModules.ts";
import { starterCards } from "../../features/projects/model/viewModels.ts";
import { HomeRoute, HomeView } from "./Home.tsx";

afterEach(async () => {
  cleanup();
  await cleanupApp();
});

const starter = { id: "probe", title: "Probe starter", summary: "S", start: async () => ok({ to: "/jobs" }) };
const modules = new Map([["materials" as const, moduleWith({ starters: [starter] })]]);
const search = { q: "", archived: false, deleted: false };
const none = () => {};
const view = (status: "live" | "offline") => (
  <HomeView starters={starterCards(modules)} projects={projectList.items} retentionDays={30} search={search}
    network={{ status, lastConfirmedAt: 0 }} loadError={null} actionError={null} nextCursor={null} onSearch={none} onStart={none}
    onCreate={none} onReload={none} onOpen={none} onRename={none} onDuplicate={none} onArchive={none} onDelete={none} onRestore={none} />
);

it("shows the starters and projects, with Restore on a deleted row", async () => {
  const rendered = render(view("live"));
  await expect.element(page.getByRole("button", { name: "Start Probe starter" })).toBeVisible();
  for (const p of projectList.items) expect(rendered.container.textContent).toContain(p.name);
  await expect.element(page.getByRole("button", { name: "Restore" }).first()).toBeVisible();
});

it("disables create and starters with the reason when offline", async () => {
  render(view("offline"));
  await expect.element(page.getByRole("button", { name: "Create project" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByRole("button", { name: "Start Probe starter" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByText("Server not reachable").first()).toBeVisible();
});

it("renames with If-Match and offers reload on a conflict without sending again", async () => {
  const project = projectList.items.find((p) => p.deletedAt === null);
  if (!project) throw new Error("the fixture has a live project");
  const path = `/api/v1/projects/${project.id}`;
  const problem = { type: "about:blank", title: "t", status: 409, code: "conflict", detail: "d", traceId: "tr", recoverable: false, issues: [] };
  const app = await renderApp(<HomeRoute search={search} modules={modules} onSearch={none} onNavigate={none} />, {
    "GET /api/v1/projects": [{ status: 200, json: projectList }],
    [`PATCH ${path}`]: [{ status: 409, json: problem }],
  });
  await expect.poll(() => document.querySelector("details summary")).not.toBeNull();
  await userEvent.click(document.querySelector("details summary")!);
  await userEvent.click(page.getByRole("button", { name: "Rename" }).first());
  await userEvent.fill(page.getByRole("textbox", { name: "Project name" }), "New name");
  await userEvent.click(page.getByRole("button", { name: "Save" }));
  await expect.element(page.getByText("Changed elsewhere. Reload to see the current version.")).toBeVisible();
  const patches = await sent(app, "PATCH", path);
  expect(patches).toHaveLength(1);
  expect(patches[0]).toMatchObject({ body: { name: "New name" }, headers: { "if-match": String(project.rowVersion) } });
});

it("navigates where a starter says", async () => {
  const visited: string[] = [];
  await renderApp(<HomeRoute search={search} modules={modules} onSearch={none} onNavigate={(to) => visited.push(to)} />,
    { "GET /api/v1/projects": [{ status: 200, json: projectList }] });
  await userEvent.click(page.getByRole("button", { name: "Start Probe starter" }));
  await expect.poll(() => visited).toEqual(["/jobs"]);
});

it("shows the offline notice and no rows when the server is gone", async () => {
  const app = await renderApp(<HomeRoute search={search} modules={modules} onSearch={none} onNavigate={none} />,
    { "GET /api/v1/projects": [{ status: 200, json: projectList }] });
  await expect.element(page.getByRole("heading", { name: "Your projects" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Restore" }).first()).toBeVisible();
  await app.stop();
  await expect.element(page.getByRole("button", { name: "Start Probe starter" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByText(/Last confirmed/)).toBeVisible();
});

it("starts one project however often the starter is pressed", async () => {
  let started = 0;
  const slow = { ...starter, start: () => { started += 1; return new Promise<never>(() => {}); } };
  await renderApp(<HomeRoute search={search} modules={new Map([["materials" as const, moduleWith({ starters: [slow] })]])}
    onSearch={none} onNavigate={none} />);
  const button = page.getByRole("button", { name: "Start Probe starter" });
  await button.click();
  await button.click({ force: true });
  expect(started).toBe(1);
});

it("creates, opens, filters and pages the projects", async () => {
  const live = projectList.items.find((p) => p.deletedAt === null && p.archivedAt === null)!;
  const created = projectDetail;
  const visited: string[] = [];
  const searches: object[] = [];
  const app = await renderApp(
    <HomeRoute search={{ ...search, cursor: "c1" }} modules={modules} onSearch={(s) => searches.push(s)} onNavigate={(to) => visited.push(to)} />,
    {
      "GET /api/v1/projects": [{ status: 200, json: { ...projectList, nextCursor: "c2" } }],
      "POST /api/v1/projects": [{ status: 201, json: created }],
    },
  );
  await userEvent.click(page.getByRole("button", { name: live.name }));
  await userEvent.click(page.getByRole("button", { name: "Create project" }));
  await userEvent.fill(page.getByRole("textbox", { name: "Name", exact: true }), "  Argon  ");
  await userEvent.click(page.getByRole("button", { name: "Create project" }));
  await expect.poll(() => visited).toEqual([`/${live.edition}/projects/${live.id}`, `/${created.edition}/projects/${created.id}`]);
  expect((await sent(app, "POST", "/api/v1/projects"))).toHaveLength(1);
  await userEvent.click(page.getByRole("button", { name: "Previous" }));
  await userEvent.click(page.getByRole("button", { name: "Next" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Archived" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Deleted" }));
  await userEvent.fill(page.getByRole("textbox", { name: "Search" }), "a");
  expect(searches).toEqual([
    search, { ...search, cursor: "c2" }, { ...search, archived: true }, { ...search, deleted: true }, { ...search, q: "a" },
  ]);
});
