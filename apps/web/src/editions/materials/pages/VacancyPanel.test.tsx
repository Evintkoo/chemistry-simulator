import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { recipeRevision, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { toRecipeInput } from "../model/ljForm.ts";
import { starterRelax } from "../model/templates.ts";
import { vacancyActions, VacancyPanelView } from "./VacancyPanel.tsx";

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
