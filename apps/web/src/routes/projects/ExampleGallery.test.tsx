import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  jobResponse, projectDetail, projectList, recipeRevision, structureRevision,
} from "../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../tests/web/testServer.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { cleanupApp, renderApp, sent } from "../../app/testdata/app.tsx";
import { moduleWith } from "../../app/testModules.ts";
import { EXAMPLES } from "../../features/projects/model/examples.ts";
import { ExampleGallery } from "./ExampleGallery.tsx";
import { HomeRoute } from "./Home.tsx";

afterEach(async () => {
  cleanup();
  await cleanupApp();
});

const example = EXAMPLES[0]!;
const modules = new Map([["materials" as const, moduleWith({})]]);
const none = () => {};
const pid = projectDetail.id;
// The hidden part of the name may be read with a space before the colon.
const run = () => page.getByRole("button", { name: new RegExp(`^Run live ?: ${example.title}$`) });
const routes: Routes = {
  "GET /api/v1/projects": [{ status: 200, json: projectList }],
  "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
  [`POST /api/v1/projects/${pid}/structures`]: [{ status: 201, json: structureRevision }],
  [`POST /api/v1/projects/${pid}/recipes`]: [{ status: 201, json: recipeRevision }],
  [`POST /api/v1/projects/${pid}/jobs`]: [{ status: 202, json: jobResponse }],
};

it("shows one card per example with run and set up, and reports which was pressed", async () => {
  const calls: string[] = [];
  const view = render(
    <ExampleGallery examples={EXAMPLES} offline={null} busy={false} onRun={(e) => calls.push(`run ${e.id}`)}
      onSetUp={(e) => calls.push(`set up ${e.id}`)} />,
  );
  expect([...view.container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(EXAMPLES.map((e) => e.title));
  await userEvent.click(run());
  await userEvent.click(page.getByRole("button", { name: new RegExp(`^Set up ?: ${example.title}$`) }));
  expect(calls).toEqual(["run lj-liquid", "set up lj-liquid"]);
});

it("blocks both buttons with the reason when the server is gone", async () => {
  const calls: string[] = [];
  render(<ExampleGallery examples={[example]} offline="Server not reachable" busy={false} onRun={() => calls.push("run")} onSetUp={none} />);
  await expect.element(run()).toHaveAttribute("aria-disabled", "true");
  await run().click({ force: true });
  expect(calls).toEqual([]);
  await expect.element(page.getByText("Server not reachable").first()).toBeInTheDocument();
});

it("Run live creates the project, structure and recipe, submits with live: true and opens the run", async () => {
  const visited: string[] = [];
  const app = await renderApp(
    <HomeRoute modules={modules} onNavigate={(to) => visited.push(to)} />, routes);
  await userEvent.click(run());
  await expect.poll(() => visited).toEqual([`/materials/runs/${jobResponse.attempt.id}`]);
  const [project] = await sent(app, "POST", "/api/v1/projects");
  expect(project).toMatchObject({ body: { edition: "materials", name: expect.stringContaining(example.name) } });
  const [recipe] = await sent(app, "POST", `/api/v1/projects/${pid}/recipes`);
  expect(recipe).toMatchObject({ body: { structureId: structureRevision.id, action: "md" } });
  const [job] = await sent(app, "POST", `/api/v1/projects/${pid}/jobs`);
  expect(job).toMatchObject({ body: { recipeId: recipeRevision.id, live: true }, headers: { "idempotency-key": expect.any(String) } });
});

it("a second press while the first is under way creates nothing more", async () => {
  const app = await renderApp(<HomeRoute modules={modules} onNavigate={none} />,
    { ...routes, "POST /api/v1/projects": [{ status: 201, hang: true }] });
  await userEvent.click(run());
  const starting = page.getByRole("button", { name: /^Starting/ });
  await expect.element(starting).toHaveAttribute("aria-busy", "true");
  await starting.click({ force: true });
  await expect.poll(async () => (await sent(app, "POST", "/api/v1/projects")).length).toBe(1);
});

it("shows why a submit failed and stays on the page", async () => {
  const problem = {
    type: "about:blank", title: "t", status: 422, code: "queue_full", detail: "The queue is full", traceId: "tr-1",
    recoverable: false, issues: [],
  };
  const visited: string[] = [];
  await renderApp(<HomeRoute modules={modules} onNavigate={(to) => visited.push(to)} />,
    { ...routes, [`POST /api/v1/projects/${pid}/jobs`]: [{ status: 422, json: problem }] });
  await userEvent.click(run());
  await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain("Could not start this example.");
  await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain("queue_full, tr-1");
  expect(visited).toEqual([]);
});

it("draws an example that has no recorded picture from its starting structure", async () => {
  const view = render(<ExampleGallery examples={[{ ...example, id: "new-one" }]} offline={null} busy={false} onRun={none} onSetUp={none} />);
  await expect.poll(() => view.container.querySelector(".home-preview canvas, .home-preview img")).not.toBeNull();
});
