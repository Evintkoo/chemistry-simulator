import { expect, it } from "vitest";
import type { BasisCatalog } from "@bstudio/contracts";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import catalog from "@bstudio/domain-core/data/basis-catalog.json" with { type: "json" };
import { projectDetail, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { EXAMPLES, previewData, runLiveFlow } from "./examples.ts";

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
  const example = EXAMPLES[0]!;
  const flow = runLiveFlow(example, "key");
  const first = flow([]);
  expect(first).toEqual({ effect: { call: "createProject", args: [{ name: example.title, edition: "materials" }] } });
  const last = flow([ok(projectDetail), ok(structureRevision), ok({ id: "r1" })]);
  expect(last).toEqual({
    effect: { call: "submitJob", args: [projectDetail.id, { recipeId: "r1", live: true }, { idempotencyKey: "key" }] },
  });
  expect(flow([ok(projectDetail), ok(structureRevision), ok({ id: "r1" }), ok({ attempt: { id: "a1" } })]))
    .toEqual({ done: { to: "/materials/runs/a1" } });
});
