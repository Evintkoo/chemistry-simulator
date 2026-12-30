import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { jobResponse, recipeRevision, recipeValidation } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { toRecipeInput } from "../model/ljForm.ts";
import { starterNve } from "../model/templates.ts";
import { designerActions, DesignerPage } from "./Designer.tsx";

afterEach(cleanupApp);

const parsed = toRecipeInput(starterNve, "s1");
if (!parsed.ok) throw new Error("starter does not parse");
const input = parsed.value;
const api = (baseUrl: string) => createApi({
  baseUrl, fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("validates and submits, then navigates to the run", async () => {
  const { commands } = await import("vitest/browser");
  const server = await commands.startServer({
    "POST /api/v1/projects/p/recipes/validate": [{ status: 200, json: recipeValidation }],
    "POST /api/v1/projects/p/recipes": [{ status: 201, json: recipeRevision }],
    "POST /api/v1/projects/p/jobs": [{ status: 202, json: jobResponse }],
  });
  try {
    const went: string[] = [];
    const actions = designerActions(api(server.url), (to) => went.push(to));
    expect((await actions.validate("p", input)).ok).toBe(true);
    expect((await actions.submit("p", input, "key-1")).ok).toBe(true);
    expect(went).toEqual([`/materials/runs/${jobResponse.attempt.id}`]);
    const requests = (await commands.serverRequests(server.id)).filter((r) => r.method === "POST");
    expect(requests.map((r) => r.body)).toEqual([input, input, { recipeId: recipeRevision.id }]);
    expect(requests[2]!.headers["idempotency-key"]).toBe("key-1");
  } finally {
    await commands.stopServer(server.id);
  }
});

it("does not navigate when the server is dead", async () => {
  const went: string[] = [];
  const actions = designerActions(api("http://127.0.0.1:1"), (to) => went.push(to));
  expect((await actions.validate("p", input)).ok).toBe(false);
  expect((await actions.submit("p", input, "k")).ok).toBe(false);
  expect(went).toEqual([]);
});

it("shows the error state when the project cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  await renderApp(<DesignerPage projectId="p" navigate={() => {}} />, { "GET /api/v1/projects/p": [{ status: 503, json: problem }] });
  await expect.element(page.getByRole("alert")).toBeVisible();
});
