import { afterEach, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { box } from "../../../../../../packages/domain-core/src/recipe/fixtures.ts";
import { recipeRevision, structureRevision, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { toRecipeInput } from "../model/ljForm.ts";
import { starterRelax } from "../model/templates.ts";
import { vacancyActions, VacancyPanel, VacancyPanelView } from "./VacancyPanel.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

const parsed = toRecipeInput(starterRelax, "s1");
if (!parsed.ok) throw new Error("starter does not parse");
const input = parsed.value;
const api = (baseUrl: string) => createApi({
  baseUrl, fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("starts the study of one atom and navigates to it", async () => {
  const server = await commands.startServer({
    "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
    "POST /api/v1/studies": [{ status: 202, json: study }],
  });
  try {
    const went: string[] = [];
    await vacancyActions(api(server.url), (to) => went.push(to)).start("p", input, 7, "key-1");
    expect(went).toEqual([`/materials/studies/${study.id}`]);
    const sent = (await commands.serverRequests(server.id)).filter((r) => r.method === "POST");
    expect(sent[1]!.body).toEqual({ projectId: "p", recipeId: recipeRevision.id, kind: "vacancy", atomId: 7 });
  } finally {
    await commands.stopServer(server.id);
  }
});

it("does not navigate when the server is dead", async () => {
  const went: string[] = [];
  const got = await vacancyActions(api("http://127.0.0.1:1"), (to) => went.push(to)).start("p", input, 1, "k");
  expect(got.ok).toBe(false);
  expect(went).toEqual([]);
});

it("renders nothing for another ensemble", async () => {
  const view = await renderApp(<VacancyPanelView projectId="p" structureId="s1" seed={1} navigate={() => {}}
    parameters={{ ok: true, value: { sampler: { kind: "nve" } } }} />);
  expect(view.container.querySelector("[aria-label='Vacancy study']")).toBeNull();
});

it("checks the atom asked for and starts the study from the page", async () => {
  const grid = box(216);
  const solid = { ...structureRevision, id: "s1", structure: { ...grid, cell: [6.6, 6.6, 6.6],
    atoms: { ...grid.atoms, positions: grid.atoms.ids.map((_, i) => [i % 6, Math.floor(i / 6) % 6, Math.floor(i / 36)].map((v) => 1.1 * v)) } } };
  const routed = inRouter(<VacancyPanel projectId="p" structureId="s1" seed={1} parameters={{ ok: true, value: input.parameters }} />);
  const app = await renderApp(routed.element, {
      "GET /api/v1/structures/s1": [{ status: 200, json: solid }],
      "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
      "POST /api/v1/studies": [{ status: 202, json: study }],
    });
  const atom = page.getByRole("textbox", { name: "Removed atom id" });
  const start = page.getByRole("button", { name: "Start vacancy study" });
  await expect.element(start, { timeout: 30_000 }).not.toHaveAttribute("aria-disabled", "true");
  await userEvent.fill(atom, "one");
  await expect.poll(() => app.container.textContent).toContain("give the id of one atom");
  await userEvent.fill(atom, "9999");
  await expect.element(start).toHaveAttribute("aria-disabled", "true");
  await userEvent.fill(atom, "2");
  await expect.element(start).not.toHaveAttribute("aria-disabled", "true");
  await start.click();
  await expect.poll(() => routed.history.location.pathname, { timeout: 20_000 }).toBe(`/materials/studies/${study.id}`);
}, 90_000);

it("says why the structure cannot be relaxed as set", async () => {
  await renderApp(<VacancyPanelView projectId="p" structureId="s1" seed={1} navigate={() => {}} parameters={{ ok: true, value: input.parameters }} />,
    { "GET /api/v1/structures/s1": [{ status: 200, json: { ...structureRevision, id: "s1" } }] });
  await expect.element(page.getByText(/box side/), { timeout: 30_000 }).toBeVisible();
});
