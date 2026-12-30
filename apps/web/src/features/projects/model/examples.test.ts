import { expect, it } from "vitest";
import type { BasisCatalog } from "@bstudio/contracts";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import catalog from "@bstudio/domain-core/data/basis-catalog.json" with { type: "json" };
import { projectDetail, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { err } from "@bstudio/domain-core";
import { networkError } from "@bstudio/web-client";
import { EXAMPLES, previewData, projectName, runLiveFlow, setUpFlow } from "./examples.ts";

const caps = { actions: ["md", "mc", "relax", "analyze", "scf", "field"], basisSets: (catalog as unknown as BasisCatalog).entries };
const ok = (value: unknown): Reply => ({ ok: true, value });

it.each(EXAMPLES)("$id is a recipe the API accepts", (example) => {
  const result = validateRecipe(example.structure(), example.recipe("018f0000-0000-7000-8000-000000000000"), caps, []);
  expect(result.ok ? "ok" : result.error.message).toBe("ok");
});

it("previews atoms for materials and nuclei for molecules", () => {
  const liquid = previewData(EXAMPLES[0]!);
  expect(liquid.kind === "structure" && liquid.atoms.length).toBe(256);
  const water = previewData(EXAMPLES.find((e) => e.id === "water")!);
  expect(water.kind === "molecule" && water.atoms.map((a) => a.z)).toEqual([8, 1, 1]);
});

it("creates, then submits live and opens the run", () => {
  const example = EXAMPLES.find((e) => e.id === "lj-gas")!;
  const flow = runLiveFlow(example, "Name", "key");
  const first = flow([]);
  expect(first).toEqual({ effect: { call: "createProject", args: [{ name: "Name", edition: "materials" }] } });
  const last = flow([ok(projectDetail), ok(structureRevision), ok({ id: "r1" })]);
  expect(last).toEqual({
    effect: { call: "submitJob", args: [projectDetail.id, { recipeId: "r1", live: true }, { idempotencyKey: "key" }] },
  });
  expect(flow([ok(projectDetail), ok(structureRevision), ok({ id: "r1" }), ok({ attempt: { id: "a1" } })]))
    .toEqual({ done: { to: "/materials/runs/a1" } });
});

it("slows the melting crystal to a quarter speed, so that the crystal is seen before it is gone", () => {
  const flow = runLiveFlow(EXAMPLES[0]!, "Name", "key");
  const before = [ok(projectDetail), ok(structureRevision), ok({ id: "r1" }), ok({ attempt: { id: "a1" } })];
  expect(flow(before)).toEqual({ effect: { call: "setLiveControl", args: ["a1", { paused: false, stepsPerSecond: 150 }] } });
  // A refusal leaves the run at full default speed; it is opened all the same.
  for (const last of [ok(undefined), err(networkError())]) {
    expect(flow([...before, last])).toEqual({ done: { to: "/materials/runs/a1" } });
  }
});

it("names a project after the example and the time", () => {
  expect(projectName(EXAMPLES[0]!, new Date(2026, 11, 30, 22, 4))).toMatch(/^Crystal melting into a liquid, 30 Dec.*22:04$/);
});

it.each(EXAMPLES)("sets up $id with a draft of its own values", (example) => {
  const flow = setUpFlow(example, "n");
  const draft = example.draft(structureRevision.id);
  expect(flow([ok(projectDetail), ok(structureRevision)])).toEqual({
    effect: { call: "putDraft", args: [projectDetail.id, { structure: null, recipe: draft }, { ifMatch: 0 }] },
  });
  expect(flow([ok(projectDetail), ok(structureRevision), ok({})]))
    .toEqual({ done: { to: `/${example.edition}/projects/${projectDetail.id}/experiments/new` } });
});
