import { expect, it } from "vitest";
import { createApi, createClientLog } from "@bstudio/web-client";
import { projectDetail, projectDraft, structureRevision } from "../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../app/flow.ts";
import { starterNve } from "./model/templates.ts";
import { startTutorial, tutorialFlow } from "./starter.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });

it("creates the project, the lattice and the draft, then opens the designer", () => {
  const flow = tutorialFlow();
  const pid = projectDetail.id;
  expect(flow([])).toEqual({
    effect: { call: "createProject", args: [{ name: expect.stringMatching(/^Crystal melting into a liquid, \d/), edition: "materials" }] },
  });
  const second = flow([ok(projectDetail)]);
  if (!("effect" in second)) throw new Error("expected a call");
  expect(second.effect.call).toBe("createStructure");
  const body = second.effect.args[1] as { structure: { atoms: { ids: number[] } } };
  expect(body.structure.atoms.ids).toHaveLength(256);
  const recipe = { baseRevisionId: structureRevision.id, value: starterNve };
  expect(flow([ok(projectDetail), ok(structureRevision)])).toEqual({
    effect: { call: "putDraft", args: [pid, { structure: null, recipe }, { ifMatch: 0 }] },
  });
  expect(flow([ok(projectDetail), ok(structureRevision), ok(projectDraft)]))
    .toEqual({ done: { to: `/materials/projects/${pid}/experiments/new` } });
});

it("stops on an error", () => {
  const error = { code: "unavailable" as const, status: 503, traceId: "t", message: "m", recoverable: true, issues: [] };
  expect(tutorialFlow()([ok(projectDetail), { ok: false, error }])).toEqual({ error });
});

it("reports a dead server", async () => {
  const api = createApi({
    baseUrl: "http://127.0.0.1:1", fetchImpl: fetch, log: createClientLog({ level: "info", now: () => 0 }),
    onServerVersion: () => {}, sleep: async () => {},
  });
  const got = await startTutorial(api);
  expect(got.ok ? "ok" : got.error.code).toBe("network");
});
