import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { artifactListMd, attemptSucceeded, jobList, projectDetail, projectList, structureRevision } from "../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { SimulationItem } from "./SimulationItem.tsx";

afterEach(cleanupApp);

const live = projectList.items.find((p) => p.deletedAt === null)!;
const project = { ...live, edition: "materials" as const };
const structure = { atoms: { ids: [1, 2], positions: [[0, 0, 0], [1, 1, 1]] }, cell: [4, 4, 4], schema: "structure.particle/1" };
const config = { action: "md", initial_temperature: 1.4, structure };
const attempt = (state: AttemptSnapshot["state"], n = 1): AttemptSnapshot =>
  ({ ...attemptSucceeded, id: `0190f000-0000-7000-8000-0000000000f${n}`, projectId: project.id, edition: "materials", action: "md", state, validity: state === "succeeded" ? "accepted" : null });
const none = () => {};
const item = (over: Partial<Parameters<typeof SimulationItem>[0]>) => (
  <ul><SimulationItem project={project} latest={undefined} menu={[]} dated={false} onStop={none} onRunAgain={none} onContinue={none} {...over} /></ul>
);

it("describes its newest run from the run's own files, with the time or the date", async () => {
  const latest = attempt("succeeded");
  const view = await renderApp(item({ latest }), { [`GET /api/v1/attempts/${latest.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config } }] });
  await expect.element(page.getByText("Molecular dynamics · 2 atoms · starts at T 1.4")).toBeVisible();
  await expect.element(page.getByRole("img", { name: `Atoms of ${project.name}` })).toBeVisible();
  const time = () => view.container.querySelector("time")!.textContent!;
  const short = time();
  view.unmount();
  const dated = await renderApp(item({ latest, dated: true }), { [`GET /api/v1/attempts/${latest.id}/artifacts`]: [{ status: 200, json: artifactListMd }] });
  expect(dated.container.querySelector("time")!.textContent!.length).toBeGreaterThan(short.length);
});

it("describes a simulation that never ran from the atoms stored for it", async () => {
  await renderApp(item({}), {
    [`GET /api/v1/projects/${project.id}`]: [{ status: 200, json: { ...projectDetail, id: project.id, recipes: [] } }],
    [`GET /api/v1/structures/${projectDetail.structures.at(-1)!.id}`]: [{ status: 200, json: structureRevision }],
  });
  await expect.element(page.getByText(/^Not run yet · \d+ atoms?$/)).toBeVisible();
  await expect.element(page.getByRole("img", { name: `Atoms of ${project.name}` })).toBeVisible();
});

it("reads the runs when opened, numbers them and acts on each as its state allows", async () => {
  const seen: string[] = [];
  const runs = [attempt("running", 3), attempt("failed", 2), attempt("cancelled", 1)];
  const latest = runs[0]!;
  await renderApp(item({ latest, onStop: (id) => seen.push(`stop ${id}`), onRunAgain: (a) => seen.push(`again ${a.id}`), onContinue: (a) => seen.push(`continue ${a.id}`) }), {
    [`GET /api/v1/attempts/${latest.id}/artifacts`]: [{ status: 200, json: artifactListMd }],
    "GET /api/v1/jobs": [{ status: 200, json: { items: runs.map((a) => ({ ...jobList.items[0]!, attempt: a })), nextCursor: null } }],
  });
  await userEvent.click(page.getByRole("button", { name: `Runs of ${project.name}` }));
  await expect.poll(() => [...document.querySelectorAll(".ui-sim-runs strong")].map((s) => s.textContent)).toEqual(["Run 3", "Run 2", "Run 1"]);
  await userEvent.click(page.getByRole("button", { name: "Stop", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "Run again", exact: true }).first());
  await userEvent.click(page.getByRole("button", { name: "Continue", exact: true }));
  expect(seen[0]).toBe(`stop ${runs[0]!.id}`);
  expect(seen.slice(1).map((s) => s.split(" ")[0])).toEqual(["again", "continue"]);
});

it("reads nothing about a deleted simulation and offers no way into it", async () => {
  const deleted = { ...project, deletedAt: "2026-12-30T00:00:00Z", purgeAt: "2027-01-29T00:00:00Z" };
  const app = await renderApp(item({ project: deleted, selection: { selected: true, onChange: none } }));
  await expect.element(page.getByText(/^Removed for good on /)).toBeVisible();
  expect(page.getByRole("link").query()).toBeNull();
  await expect.element(page.getByRole("checkbox")).toBeChecked();
  expect(await sent(app, "GET", `/api/v1/projects/${project.id}`)).toEqual([]);
});
