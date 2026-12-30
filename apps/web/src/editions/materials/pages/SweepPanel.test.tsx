import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { recipeRevision, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { starterNve } from "../model/templates.ts";
import { toRecipeInput } from "../model/ljForm.ts";
import { sweepActions, SweepPanelView } from "./SweepPanel.tsx";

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
