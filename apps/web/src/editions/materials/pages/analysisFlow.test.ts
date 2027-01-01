import { expect, it } from "vitest";
import type { ArtifactListResponse } from "@bstudio/contracts";
import { artifactListMd, attemptSucceeded, jobResponse, projectDetail, recipeRevision } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { analysisFlow, computeFlow } from "./analysisFlow.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });
const error = { code: "queue_full" as const, status: 429, traceId: "t", message: "full", recoverable: true, issues: [] };
const scalar = (value: number) => ({ value, units: "sigma" });
const source = {
  ...artifactListMd,
  manifest: { ...artifactListMd.manifest!, summary: { cell_x: scalar(10), cell_y: scalar(20), cell_z: scalar(40) } },
} as unknown as ArtifactListResponse;
const project = { ...projectDetail, recipes: [{ id: attemptSucceeded.recipeId, structureId: "s1", action: "md", configSha256: "", createdAt: "" }] };

it("asks for the project, the recipe and the job in order and ends with the attempt", () => {
  const flow = computeFlow(attemptSucceeded, source, "rdf", "key-1");
  expect(flow([])).toEqual({ effect: { call: "getProject", args: [attemptSucceeded.projectId] } });
  const second = flow([ok(project)]) as { effect: { call: string; args: [string, { structureId: string; inputs: unknown; parameters: { definition: unknown } }] } };
  expect(second.effect.call).toBe("createRecipe");
  expect(second.effect.args[1].structureId).toBe("s1");
  expect(second.effect.args[1].inputs).toEqual([{ name: "run", attemptId: attemptSucceeded.id }]);
  expect(second.effect.args[1].parameters.definition).toEqual({ kind: "rdf", bins: 200, r_max: 5 });
  expect(flow([ok(project), ok(recipeRevision)])).toEqual({
    effect: { call: "submitJob", args: [attemptSucceeded.projectId, { recipeId: recipeRevision.id }, { idempotencyKey: "key-1" }] },
  });
  expect(flow([ok(project), ok(recipeRevision), ok(jobResponse)])).toEqual({ done: jobResponse.attempt.id });
});

it("stops on an error reply and on a recipe the project does not hold", () => {
  const flow = computeFlow(attemptSucceeded, source, "msd", "key-1");
  expect(flow([{ ok: false, error }])).toEqual({ error });
  expect(flow([ok({ ...project, recipes: [] })])).toMatchObject({ error: { code: "not_found" } });
});

it("reads the rows of the analysis artifact", () => {
  const rdf = { ...artifactListMd.artifacts[0]!, name: "rdf.bsar", shape: [2, 2] };
  const list = { ...artifactListMd, artifacts: [rdf] };
  const flow = analysisFlow("a1", "rdf");
  expect(flow([])).toEqual({ effect: { call: "listArtifacts", args: ["a1"] } });
  expect(flow([ok(list)])).toEqual({ effect: { call: "rows", args: [rdf, 0, 2] } });
  const done = flow([ok(list), ok(Float64Array.from([0.5, 1, 1.5, 2]))]) as unknown as { done: { table: { x: { unit: string }; y: { id: string }[] } } };
  expect(done.done.table.x.unit).toBe("σ");
  expect(done.done.table.y.map((c) => c.id)).toEqual(["g"]);
  expect(analysisFlow("a1", "msd")([ok(list)])).toEqual({ done: { table: null, list } });
});

it("counts no frames when the run stored no positions", () => {
  const bare = { ...source, artifacts: [] } as ArtifactListResponse;
  const second = computeFlow(attemptSucceeded, bare, "msd", "k")([ok(project)]) as unknown as { effect: { args: [string, { parameters: { definition: unknown } }] } };
  expect(second.effect.args[1].parameters.definition).toEqual({ kind: "msd", max_lag_frames: 0 });
});
