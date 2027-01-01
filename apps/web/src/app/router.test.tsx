import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import type { EditionModule } from "./editionRegistry.ts";
import { artifactListMd, attemptSucceeded, capabilities, comparison, jobList, projectDetail, projectList } from "../../../../tests/web/fixtures.ts";
import { StudyButton } from "../features/live/ui/StudyButton.tsx";
import { createAppRouter } from "./router.tsx";
import { cleanupApp, renderApp } from "./testdata/app.tsx";
import { moduleWith } from "./testModules.ts";

afterEach(cleanupApp);

const at = (path: string, modules: ReadonlyMap<"materials" | "quantum", EditionModule> = new Map()) =>
  renderApp(<RouterProvider router={createAppRouter(modules, createMemoryHistory({ initialEntries: [path] }))} />);

it.each(["/physics/runs/y", "/quantum/reference", "/no/such/page"])("%s is not found", async (path) => {
  await at(path);
  await expect.element(page.getByText("Page not found")).toBeVisible();
});

it("renders a module page when the module is there", async () => {
  const module = moduleWith();
  module.pages.reference = () => <p>Probe reference</p>;
  await at("/materials/reference", new Map([["materials", module]]));
  await expect.element(page.getByText("Probe reference")).toBeVisible();
});

it("sends the former Jobs address to the runs of My simulations", async () => {
  const router = createAppRouter(new Map(), createMemoryHistory({ initialEntries: ["/jobs?state=failed"] }));
  await renderApp(<RouterProvider router={router} />, { "GET /api/v1/jobs": [{ status: 200, json: { items: [], nextCursor: null } }] });
  await expect.element(page.getByRole("heading", { level: 1, name: "My simulations" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/simulations");
  expect(router.state.location.search).toEqual({ view: "runs", state: "failed" });
});

it("keeps Help, the reference checks and About one click apart", async () => {
  await at("/docs", new Map([["materials", moduleWith()]]));
  await page.getByRole("link", { name: "Reference checks" }).click();
  await expect.element(page.getByRole("link", { name: "Atoms in a box", exact: true })).toHaveAttribute("href", "/materials/reference");
  await page.getByRole("link", { name: "About" }).click();
  await expect.element(page.getByText("Health checks")).toBeVisible();
});

it.each(["temperature", "bond"])("opens the study sheet of a run when a question on Home asks for it (%s)", async (asked) => {
  const run = { ...attemptSucceeded, edition: "materials" as const };
  const module = moduleWith({ studySheet: (_, props) => <StudyButton asked={props.asked}>Study form</StudyButton> });
  const api = {
    [`GET /api/v1/attempts/${run.id}`]: [{ status: 200, json: run }],
    [`GET /api/v1/attempts/${run.id}/events`]: [{ status: 200, sse: [] }],
    [`GET /api/v1/attempts/${run.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, manifest: null, artifacts: [] } }],
  };
  const router = createAppRouter(new Map([["materials", module]]),
    createMemoryHistory({ initialEntries: [`/materials/runs/${run.id}?study=${asked}`] }));
  await renderApp(<RouterProvider router={router} />, api);
  await expect.element(page.getByRole("dialog", { name: "Study" })).toBeVisible();
});

const json = (body: unknown) => [{ status: 200, json: body }];
const routed = async (path: string, modules: ReadonlyMap<"materials" | "quantum", EditionModule>, routes = {}) => {
  const router = createAppRouter(modules, createMemoryHistory({ initialEntries: [path] }));
  const app = await renderApp(<RouterProvider router={router} />, routes);
  return { router, app, path: () => router.state.location.pathname };
};
const queue = (running: number, queued: number) => ({ "GET /api/v1/capabilities": json({ ...capabilities, queue: { ...capabilities.queue, running, queued } }) });
const click = (node: Element, over: MouseEventInit = {}) => node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...over }));

it("keeps plain links inside the app and leaves the others to the browser", async () => {
  await page.viewport(1280, 800);
  const { path } = await routed("/compare", new Map([["materials", moduleWith()]]), queue(0, 2));
  await expect.element(page.getByRole("link", { name: "2 waiting" })).toBeVisible();
  const shell = document.querySelector("main")!;
  // Whatever the shell leaves alone is stopped here, or the test page would leave.
  const passed: string[] = [];
  const stop = (e: Event) => { if (!e.defaultPrevented) { passed.push((e.target as Element).getAttribute("href") ?? "none"); e.preventDefault(); } };
  window.addEventListener("click", stop);
  const add = (href: string | null, attributes: Record<string, string> = {}) => {
    const a = document.createElement("a");
    if (href !== null) a.setAttribute("href", href);
    for (const [k, v] of Object.entries(attributes)) a.setAttribute(k, v);
    shell.append(a);
    return a;
  };
  for (const href of [null, "https://example.invalid/", "//example.invalid/", "/api/v1/x"]) click(add(href));
  click(add("/docs", { download: "" }));
  for (const over of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) click(add("/settings"), over);
  expect(path()).toBe("/compare");
  expect(passed).toHaveLength(10);
  click(add("/settings"));
  await expect.poll(path).toBe("/settings");
  await expect.element(page.getByRole("link", { name: "Preferences" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect.element(page.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
  expect(document.activeElement).toBe(document.querySelector("main"));
  window.removeEventListener("click", stop);
});

it("says how many runs are going on, on a page that has no place in the top bar", async () => {
  await routed("/no/such/page", new Map(), queue(1, 0));
  await expect.element(page.getByRole("link", { name: "1 running" })).toHaveAttribute("href", "/simulations?only=running");
  expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
});

it.each(["/physics/projects/p", "/materials/projects/p/structure", "/physics/projects/p/structure", "/quantum/projects/p/experiments/new",
  "/physics/projects/p/experiments/new", "/quantum/studies/s", "/physics/studies/s", "/physics/reference", "/physics/compare"])(
  "%s has no page", async (path) => {
    const module = moduleWith();
    module.pages = {} as never;
    await routed(path, new Map([["materials", module]]));
    await expect.element(page.getByText("Page not found")).toBeVisible();
  });

it("hands each page of an edition its ids", async () => {
  const module = moduleWith();
  module.pages.structure = ({ projectId }) => <p>Structure of {projectId}</p>;
  module.pages.experiment = ({ projectId }) => <p>Experiment of {projectId}</p>;
  module.pages.study = ({ studyId }) => <p>Study {studyId}</p>;
  const { router } = await routed("/materials/projects/p1/structure", new Map([["materials", module]]));
  await expect.element(page.getByText("Structure of p1")).toBeVisible();
  router.history.push("/materials/projects/p2/experiments/new");
  await expect.element(page.getByText("Experiment of p2")).toBeVisible();
  router.history.push("/materials/studies/s3");
  await expect.element(page.getByText("Study s3")).toBeVisible();
});

it("shows the records of a simulation whose kind has no pages here, and offers both compare pages", async () => {
  const detail = { ...projectDetail, id: projectList.items[0]!.id };
  const { router, path } = await routed(`/quantum/projects/${detail.id}?view=history`, new Map(), {
    [`GET /api/v1/projects/${detail.id}`]: json(detail),
    "GET /api/v1/jobs": json({ items: [], nextCursor: null }),
  });
  await expect.element(page.getByRole("heading", { level: 1, name: detail.name })).toBeVisible();
  router.history.push("/compare");
  await expect.element(page.getByRole("heading", { level: 1, name: "Compare" })).toBeVisible();
  expect(path()).toBe("/compare");
});

it("keeps the choices of My simulations and of a comparison in the address", async () => {
  const module = moduleWith();
  const ids = comparison.series.map((s) => s.attemptId);
  const done = ids.map((id, i) => ({ ...jobList.items[0]!, jobId: id, attempt: { ...jobList.items[0]!.attempt, id, projectName: `Box ${i}`,
    edition: "materials" as const, state: "succeeded" as const, validity: "accepted" as const } }));
  const { router, path } = await routed("/simulations", new Map([["materials", module]]), {
    "GET /api/v1/projects": json({ items: [], nextCursor: null }),
    "GET /api/v1/jobs": json({ items: done, nextCursor: null }),
    [`GET /api/v1/attempts/${ids[0]}/artifacts`]: json(artifactListMd),
  });
  await page.getByRole("radio", { name: "Runs" }).click();
  await expect.poll(() => router.state.location.search).toEqual({ view: "runs" });
  router.history.push(`/materials/compare?runs=${ids[0]}`);
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Remove A/ }).click();
  await expect.poll(() => router.state.location.search).toEqual({ runs: [] });
  expect(path()).toBe("/materials/compare");
});
