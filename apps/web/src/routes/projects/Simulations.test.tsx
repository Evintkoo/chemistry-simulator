import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { jobList, projectDetail, projectDraft, projectList, structureRevision } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import type { SimulationsSearch } from "../../app/search.ts";
import { moduleWith } from "../../app/testModules.ts";
import { SimulationsRoute } from "./Simulations.tsx";

afterEach(cleanupApp);
// The filters stand open from 600 px on.
beforeEach(() => page.viewport(1280, 800));

const base = projectList.items.find((p) => p.deletedAt === null && p.archivedAt === null)!;
const id = (n: number) => `0190f000-0000-7000-8000-00000000000${n}`;
const projects = [1, 2].map((n) => ({ ...base, id: id(n), name: `Melt ${n}`, edition: "materials" as const }));
const job = jobList.items[0]!;
const runs = projects.map((p, i) => ({
  ...job,
  attempt: { ...job.attempt, id: id(5 + i), projectId: p.id, edition: p.edition, action: "md", state: i === 0 ? ("running" as const) : ("failed" as const), validity: null, createdAt: new Date().toISOString() },
}));

const routes = {
  "GET /api/v1/projects": [{ status: 200, json: { items: projects, nextCursor: null } }],
  "GET /api/v1/jobs": [{ status: 200, json: { items: runs, nextCursor: null } }],
};

const element = (search: SimulationsSearch, seen: unknown[]) => (
  <SimulationsRoute search={search} modules={new Map([["materials" as const, moduleWith()]])} onSearch={(s) => seen.push(s)}
    onNavigate={(to) => seen.push(to)} onCompare={(edition, ids) => seen.push([edition, ids])} />
);

const click = (name: string) => userEvent.click(page.getByRole("button", { name, exact: true }));

it("groups by day, shows one chip each, and deletes all of them in four clicks", async () => {
  const app = await renderApp(element({}, []), {
    ...routes,
    [`DELETE /api/v1/projects/${id(1)}`]: [{ status: 204 }],
    [`DELETE /api/v1/projects/${id(2)}`]: [{ status: 204 }],
  });
  await expect.element(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect.element(page.getByText("Running", { exact: true }).first()).toBeVisible();
  expect([...app.container.querySelectorAll(".ui-sim-list .ui-badge")].map((b) => b.textContent).sort()).toEqual(["●Running", "✕Failed"]);
  await click("Select");
  await click("Select all");
  await click("Delete");
  await userEvent.click(page.getByRole("dialog", { name: "Delete 2 simulations?" }).getByRole("button", { name: "Delete" }));
  await expect.poll(async () => (await app.requests()).filter((r) => r.method === "DELETE").length).toBe(2);
});

it("keeps only running or problem simulations", async () => {
  const app = await renderApp(element({ only: "problems" }, []), routes);
  await expect.element(page.getByRole("link", { name: "Melt 2" })).toBeVisible();
  expect(app.container.textContent).not.toContain("Melt 1");
});

it("opens a run of a simulation in two clicks, and continues or stops from there", async () => {
  const app = await renderApp(element({}, []), {
    ...routes,
    [`POST /api/v1/attempts/${id(5)}/cancel`]: [{ status: 202, json: runs[0]!.attempt }],
  });
  await click("Runs of Melt 1");
  await expect.element(page.getByRole("link", { name: /^Open/ }).first()).toBeVisible();
  await click("Stop");
  await expect.poll(async () => (await sent(app, "POST", `/api/v1/attempts/${id(5)}/cancel`)).length).toBe(1);
});

it("renames with If-Match, compares two of a kind, and reports filters", async () => {
  const seen: unknown[] = [];
  const app = await renderApp(element({}, seen), { ...routes, [`PATCH /api/v1/projects/${id(1)}`]: [{ status: 200, json: { ...projectDetail, id: id(1) } }] });
  await click("Actions for Melt 1");
  await click("Rename");
  await userEvent.fill(page.getByRole("textbox", { name: "Simulation name" }), "Hot");
  await click("Save");
  await expect.poll(async () => (await sent(app, "PATCH", `/api/v1/projects/${id(1)}`))[0]).toMatchObject({ body: { name: "Hot" }, headers: { "if-match": String(base.rowVersion) } });
  await click("Select");
  await click("Select all");
  await click("Compare");
  await userEvent.click(page.getByRole("radio", { name: "Running" }));
  await userEvent.selectOptions(page.getByLabelText("Show"), "deleted");
  await userEvent.click(page.getByRole("radio", { name: "Runs", exact: true }));
  expect(seen.slice(0, 4)).toMatchObject([["materials", expect.any(Array)], { only: "running" }, { show: "deleted" }, { view: "runs" }]);
});

it("creates a simulation with the default setup under a free name", async () => {
  const app = await renderApp(element({}, []), {
    "GET /api/v1/projects": [{ status: 200, json: { items: [{ ...base, name: "Atoms in a box" }], nextCursor: null } }],
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    [`POST /api/v1/projects/${projectDetail.id}/structures`]: [{ status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } }],
  });
  await click("New simulation");
  await click("Atoms in a box");
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/projects"))[0]).toMatchObject({ body: { name: "Atoms in a box 2", edition: "materials" } });
});

it("says what an empty list means", async () => {
  await renderApp(element({ q: "zz" }, []), { "GET /api/v1/projects": [{ status: 200, json: { items: [], nextCursor: null } }], "GET /api/v1/jobs": routes["GET /api/v1/jobs"] });
  await expect.element(page.getByText("Nothing matches “zz”.")).toBeVisible();
});


// More than one page of each: the old simulation is on the second page by creation date, and so is its rerun by job date.
const old = { ...base, id: id(8), name: "Old melt", edition: "materials" as const, createdAt: "2026-01-01T00:00:00Z" };
const rerun = { ...job, attempt: { ...job.attempt, id: id(9), projectId: old.id, edition: old.edition, action: "md", state: "running" as const, validity: null, createdAt: new Date(Date.now() + 1000).toISOString() } };
const finished = runs.map((r) => ({ ...r, attempt: { ...r.attempt, state: "succeeded" as const } }));
// Each page answers to its cursor, so that a refetch reads the same list again.
const paged = {
  "GET /api/v1/projects?cursor=": [{ status: 200, json: { items: projects, nextCursor: "p2" } }],
  "GET /api/v1/projects?cursor=p2": [{ status: 200, json: { items: [old], nextCursor: null } }],
  "GET /api/v1/jobs?cursor=": [{ status: 200, json: { items: finished, nextCursor: "j2" } }],
  "GET /api/v1/jobs?cursor=j2": [{ status: 200, json: { items: [rerun], nextCursor: null } }],
};
const names = (container: Element) => [...container.querySelectorAll(".ui-sim-name")].map((a) => a.textContent);

it("finds a running simulation however old it is, and lists by last activity", async () => {
  const running = await renderApp(element({ only: "running" }, []), paged);
  await expect.poll(() => names(running.container)).toEqual(["Old melt"]);
});

it("puts an old simulation that just ran first", async () => {
  const all = await renderApp(element({}, []), paged);
  await expect.poll(() => names(all.container)[0]).toBe("Old melt");
});

it("can compare a simulation whose newest run is far down the list, and says why it cannot compare", async () => {
  const seen: unknown[] = [];
  const app = await renderApp(element({}, seen), paged);
  await click("Select");
  await expect.element(page.getByText("Choose two or more to compare.")).toBeVisible();
  await userEvent.click(page.getByRole("checkbox", { name: "Select Old melt" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select Melt 1" }));
  // Coming back to the window reads both lists again, page by page.
  const reads = async () => [(await sent(app, "GET", "/api/v1/projects")).length, (await sent(app, "GET", "/api/v1/jobs")).length];
  const before = await reads();
  window.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(async () => (await reads()).every((n, i) => n >= before[i]! + 2)).toBe(true);
  await expect.element(page.getByRole("checkbox", { name: "Select Old melt" })).toBeChecked();
  await expect.element(page.getByRole("checkbox", { name: "Select Melt 1" })).toBeChecked();
  await expect.element(page.getByRole("button", { name: "Compare", exact: true })).toBeEnabled();
  await click("Compare");
  await expect.poll(() => seen).toEqual([["materials", expect.arrayContaining([id(9), id(5)])]]);
});

const refused = { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } };
const listed = (items: unknown[], jobs: unknown[] = []) => ({
  "GET /api/v1/projects": [{ status: 200, json: { items, nextCursor: null } }],
  "GET /api/v1/jobs": [{ status: 200, json: { items: jobs, nextCursor: null } }],
});
const changes = async (app: { requests(): Promise<{ method: string; path: string; body: unknown }[]> }) =>
  (await app.requests()).filter((r) => r.method !== "GET").map((r) => [r.method, r.path, r.body]);

it("acts on one simulation from its menu, cancels a rename and closes a delete without deleting", async () => {
  const [one] = projects;
  const path = `/api/v1/projects/${one!.id}`;
  const done = { status: 200, json: { ...projectDetail, id: one!.id } };
  const app = await renderApp(element({}, []), { ...listed([one]), [`PATCH ${path}`]: [done], "POST /api/v1/projects": [{ status: 201, json: projectDetail }], [`DELETE ${path}`]: [{ status: 204 }] });
  const menu = async (entry: string) => {
    await click("Actions for Melt 1");
    await click(entry);
  };
  await menu("Rename");
  await userEvent.click(page.getByRole("textbox", { name: "Simulation name" }));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => page.getByRole("textbox", { name: "Simulation name" }).query()).toBeNull();
  await menu("Duplicate");
  await expect.poll(async () => (await changes(app)).length).toBe(1);
  await menu("Archive");
  await expect.poll(async () => (await changes(app)).length).toBe(2);
  await menu("Delete");
  await expect.element(page.getByText("It can be restored for 30 days.")).toBeVisible();
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Close" }));
  expect(await changes(app)).toHaveLength(2);
  await menu("Delete");
  await userEvent.click(page.getByRole("dialog", { name: "Delete Melt 1?" }).getByRole("button", { name: "Delete" }));
  await expect.poll(async () => (await changes(app)).map((c) => c[0])).toEqual(["POST", "PATCH", "DELETE"]);
});

it("restores, unarchives and stops at the first refusal", async () => {
  const deleted = projects.map((p) => ({ ...p, deletedAt: "2026-12-30T00:00:00Z", purgeAt: "2027-01-29T00:00:00Z" }));
  const restore = (n: number) => `/api/v1/projects/${id(n)}/restore`;
  const app = await renderApp(element({ show: "deleted" }, []), { ...listed(deleted), [`POST ${restore(1)}`]: [refused], [`POST ${restore(2)}`]: [refused] });
  await click("Select");
  await expect.element(page.getByRole("button", { name: "Restore", exact: true }).first()).toBeDisabled();
  await click("Select all");
  await userEvent.click(page.getByRole("group", { name: "Selected simulations" }).getByRole("button", { name: "Restore" }));
  await expect.element(page.getByText("unsupported")).toBeVisible();
  expect(await changes(app)).toHaveLength(1);
  await click("Select");
  await click("Actions for Melt 2");
  await click("Restore");
  await expect.poll(async () => (await changes(app)).at(-1)?.[1]).toBe(restore(2));
  await cleanupApp();

  const archived = [{ ...projects[0]!, archivedAt: "2026-12-30T00:00:00Z" }];
  const path = `/api/v1/projects/${id(1)}`;
  const second = await renderApp(element({ show: "archived" }, []), { ...listed(archived), [`PATCH ${path}`]: [{ status: 200, json: projectDetail }] });
  await click("Select");
  await userEvent.click(page.getByRole("checkbox", { name: "Select Melt 1" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select Melt 1" }));
  await expect.element(page.getByText("0 selected")).toBeVisible();
  await userEvent.click(page.getByRole("checkbox", { name: "Select Melt 1" }));
  await click("Unarchive");
  await expect.poll(async () => (await changes(second))[0]?.[2]).toEqual({ archived: false });
  await click("Actions for Melt 1");
  await click("Unarchive");
  await expect.poll(async () => (await changes(second)).length).toBe(2);
});

it("runs a failed run again and continues a stopped one", async () => {
  const states = ["failed", "cancelled"] as const;
  const jobs = states.map((state, i) => ({ ...runs[i]!, attempt: { ...runs[i]!.attempt, state } }));
  const reply = [{ status: 202, json: { jobId: job.jobId, attempt: job.attempt } }];
  const app = await renderApp(element({}, []), { ...listed(projects, jobs), [`POST /api/v1/attempts/${id(5)}/retry`]: reply, [`POST /api/v1/attempts/${id(6)}/resume`]: reply });
  await click("Runs of Melt 1");
  await userEvent.click(page.getByRole("button", { name: "Run again", exact: true }).first());
  await click("Runs of Melt 2");
  await userEvent.click(page.getByRole("button", { name: "Continue", exact: true }).first());
  await expect.poll(async () => (await changes(app)).map((c) => c[1])).toEqual([`/api/v1/attempts/${id(5)}/retry`, `/api/v1/attempts/${id(6)}/resume`]);
});

it("says why a choice cannot be compared, and what an empty list means in each view", async () => {
  await renderApp(element({}, []), listed([projects[0]!, { ...projects[1]!, edition: "quantum" as const }], runs));
  await click("Select");
  await click("Select all");
  await expect.element(page.getByText("Choose simulations of one kind to compare.")).toBeVisible();
  await cleanupApp();
  await renderApp(element({}, []), listed(projects, [runs[0]!]));
  await click("Select");
  await click("Select all");
  await expect.element(page.getByText("Melt 2 has not run, so there is nothing to compare.")).toBeVisible();
  await cleanupApp();
  for (const [search, words] of [
    [{ show: "deleted" }, "Nothing to restore."], [{ show: "archived" }, "Nothing is archived."], [{ only: "running" }, "Nothing is running."],
    [{ only: "problems" }, "No run has a problem."], [{}, "No simulations yet. Start one from an example on Home."],
  ] as const) {
    await renderApp(element(search, []), listed([]));
    await expect.element(page.getByText(words)).toBeVisible();
    await cleanupApp();
  }
});

it("reports the search, kind and list it is asked for, and shows a list that cannot be read", async () => {
  const seen: unknown[] = [];
  await renderApp(element({ kind: "materials", cursor: "x" }, seen), { "GET /api/v1/projects": [refused], "GET /api/v1/jobs": routes["GET /api/v1/jobs"] });
  await expect.element(page.getByText("unsupported")).toBeVisible();
  await userEvent.fill(page.getByRole("searchbox", { name: "Search" }), "a");
  await userEvent.click(page.getByRole("radio", { name: "Molecule" }));
  expect(seen).toEqual([{ q: "a", kind: "materials" }, { kind: "quantum" }]);
  await cleanupApp();
  const back: unknown[] = [];
  await renderApp(element({ view: "runs" }, back), listed([]));
  await userEvent.click(page.getByRole("radio", { name: "Simulations" }));
  await userEvent.selectOptions(page.getByRole("combobox", { name: "State" }), "failed");
  expect(back[0]).toEqual({});
  expect(back[1]).toMatchObject({ view: "runs" });
});

it("shows fifty at a time", async () => {
  const many = Array.from({ length: 101 }, (_, i) => ({ ...base, id: `0190f000-0000-7000-8000-000000000${String(100 + i)}`, name: `Box ${i}`, edition: "materials" as const }));
  const seen: unknown[] = [];
  await renderApp(element({ cursor: "1" }, seen), listed(many));
  await click("Previous");
  await click("Next");
  await cleanupApp();
  await renderApp(element({ cursor: "2" }, seen), listed(many));
  await click("Previous");
  expect(seen).toEqual([{}, { cursor: "2" }, { cursor: "1" }]);
});

it("creates a molecule and opens its setup, and says when the names cannot be read", async () => {
  const seen: unknown[] = [];
  await renderApp(element({}, seen), {
    "GET /api/v1/projects": [{ status: 200, json: { items: [], nextCursor: null } }, { status: 200, json: { items: [], nextCursor: null } }, refused],
    "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
    [`POST /api/v1/projects/${projectDetail.id}/structures`]: [{ status: 201, json: structureRevision }],
    [`PUT /api/v1/projects/${projectDetail.id}/draft`]: [{ status: 200, json: projectDraft }],
  });
  await click("New simulation");
  await click("Atoms in a box");
  await expect.poll(() => seen).toEqual([`/materials/projects/${projectDetail.id}/experiments/new`]);
  await click("New simulation");
  await click("Atoms in a box");
  await expect.element(page.getByText("unsupported").first()).toBeVisible();
});
