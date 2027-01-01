import { afterEach, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { box } from "../../../../../../packages/domain-core/src/recipe/fixtures.ts";
import { recipeRevision, structureRevision, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { starterNve } from "../model/templates.ts";
import { toRecipeInput } from "../model/ljForm.ts";
import { sweepActions, SweepPanel, SweepPanelView } from "./SweepPanel.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

const parsed = toRecipeInput(starterNve, "s1");
if (!parsed.ok) throw new Error("starter does not parse");
const input = parsed.value;
const spec = { kind: "sweep" as const, temperatures: [1], densities: [0.8], seeds: [1] };
const api = (baseUrl: string) => createApi({
  baseUrl, fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("submits the study and navigates to it", async () => {
  const server = await commands.startServer({
    "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
    "POST /api/v1/studies": [{ status: 202, json: study }],
  });
  try {
    const went: string[] = [];
    await sweepActions(api(server.url), (to) => went.push(to)).submit("p", input, spec, "key-1");
    expect(went).toEqual([`/materials/studies/${study.id}`]);
    const sent = (await commands.serverRequests(server.id)).filter((r) => r.method === "POST");
    expect(sent.map((r) => r.body)).toEqual([input, { projectId: "p", recipeId: recipeRevision.id, ...spec }]);
    expect(sent[1]!.headers["idempotency-key"]).toBe("key-1");
  } finally {
    await commands.stopServer(server.id);
  }
});

it("does not navigate when the server is dead", async () => {
  const went: string[] = [];
  const got = await sweepActions(api("http://127.0.0.1:1"), (to) => went.push(to)).submit("p", input, spec, "k");
  expect(got.ok).toBe(false);
  expect(went).toEqual([]);
});

it("renders nothing for a relaxation", async () => {
  const view = await renderApp(<SweepPanelView projectId="p" structureId="s1" seed={1} navigate={() => {}}
    parameters={{ ok: true, value: { sampler: { kind: "relax" } } }} />);
  expect(view.container.querySelector("[aria-label=Sweep]")).toBeNull();
});

// 216 atoms on a cubic grid, enough for the cutoff at the densities asked for.
const grid = box(216);
const cubic = { ...grid, cell: [6.6, 6.6, 6.6],
  atoms: { ...grid.atoms, positions: grid.atoms.ids.map((_, i) => [i % 6, Math.floor(i / 6) % 6, Math.floor(i / 36)].map((v) => 1.1 * v)) } };
const solid = { ...structureRevision, id: "s1", structure: cubic };
const routes = { "GET /api/v1/structures/s1": [{ status: 200, json: solid }] };

it("previews every point, says why it may not be submitted, and submits the sweep once", async () => {
  const routed = inRouter(<SweepPanel projectId="p" structureId="s1" seed={1} parameters={{ ok: true, value: input.parameters }} />);
  const app = await renderApp(routed.element, {
    ...routes,
    "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
    "POST /api/v1/studies": [{ status: 202, json: study }],
  });
  const points = () => app.container.querySelectorAll("[data-testid=sweep-point]").length;
  await expect.poll(points, { timeout: 30_000 }).toBe(2);
  const seeds = page.getByRole("textbox", { name: "Seeds" });
  await userEvent.fill(seeds, "1, 1");
  await expect.poll(() => app.container.textContent).toContain("each value may appear once");
  expect(points()).toBe(0);
  const submit = page.getByRole("button", { name: "Submit sweep" });
  await expect.element(submit).toHaveAttribute("aria-disabled", "true");
  await userEvent.fill(seeds, Array.from({ length: 2000 }, (_, i) => i).join(","));
  await expect.poll(() => app.container.textContent, { timeout: 20_000 }).toMatch(/A study has at most \d+ points/);
  expect(points()).toBe(0);
  await userEvent.fill(seeds, "1");
  await userEvent.fill(page.getByRole("textbox", { name: /^Densities/ }), "500");
  await expect.poll(() => app.container.textContent, { timeout: 20_000 }).toContain("Some points are refused");
  await userEvent.fill(page.getByRole("textbox", { name: /^Densities/ }), "0.8");
  await expect.poll(points, { timeout: 20_000 }).toBe(1);
  await submit.click();
  await expect.poll(() => routed.history.location.pathname, { timeout: 20_000 }).toBe(`/materials/studies/${study.id}`);
  expect(await sent(app, "POST", "/api/v1/studies")).toHaveLength(1);
}, 90_000);

it("says why the structure cannot be sampled as set", async () => {
  await renderApp(<SweepPanelView projectId="p" structureId="s1" seed={1} navigate={() => {}} parameters={{ ok: true, value: input.parameters }} />,
    { "GET /api/v1/structures/s1": [{ status: 200, json: { ...structureRevision, id: "s1" } }] });
  await expect.element(page.getByText(/box side/), { timeout: 30_000 }).toBeVisible();
});
