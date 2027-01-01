import { expect, it } from "vitest";
import { err, ok } from "@bstudio/domain-core";
import { rerunFlow, type Rerun } from "./rerunFlow.ts";

const input = { action: "md" as const, seed: 1, parameters: { a: 1 }, inputs: [] };
const base: Rerun = { projectId: "p", recipeId: "r", runId: "a", structure: null, oldStructure: { cell: [1, 1, 1] } as never,
  input, stop: false, intentKey: "k" };

/** Answers each call as the server would and records what was asked. */
function run(o: Rerun, answers: Record<string, unknown> = {}) {
  const calls: { call: string; args: readonly unknown[] }[] = [];
  const replies: Parameters<ReturnType<typeof rerunFlow>>[0][number][] = [];
  const reply: Record<string, unknown> = {
    getProject: ok({ recipes: [{ id: "r", structureId: "s-old" }] }), createStructure: ok({ id: "s-new" }),
    createRecipe: ok({ id: "r-new" }), cancelAttempt: ok({}), submitJob: ok({ attempt: { id: "a-new" } }), ...answers,
  };
  for (;;) {
    const step = rerunFlow(o)(replies);
    if (!("effect" in step)) return { calls, end: step };
    calls.push(step.effect);
    replies.push(reply[step.effect.call] as never);
  }
}
const names = (r: ReturnType<typeof run>) => r.calls.map((c) => c.call);

it("runs the same recipe again when nothing changed", () => {
  const got = run({ ...base, input: null });
  expect(names(got)).toEqual(["submitJob"]);
  expect(got.calls[0]!.args).toEqual(["p", { recipeId: "r", live: true }, { idempotencyKey: "k" }]);
  expect(got.end).toEqual({ done: { id: "a-new" } });
});

it("keeps the atoms of the run when only settings changed", () => {
  const got = run(base);
  expect(names(got)).toEqual(["getProject", "createRecipe", "submitJob"]);
  expect(got.calls[1]!.args).toEqual(["p", { ...input, structureId: "s-old" }]);
});

it("stores new atoms first", () => {
  const got = run({ ...base, structure: { cell: [2, 2, 2] } as never });
  expect(names(got)).toEqual(["createStructure", "createRecipe", "submitJob"]);
  expect(got.calls[1]!.args).toEqual(["p", { ...input, structureId: "s-new" }]);
});

it("stops the run only after the server has accepted the new one", () => {
  expect(names(run({ ...base, stop: true }))).toEqual(["getProject", "createRecipe", "submitJob", "cancelAttempt"]);
  for (const refused of ["createRecipe", "submitJob"]) {
    const got = run({ ...base, stop: true }, { [refused]: err({ code: "unavailable" }) });
    expect(names(got)).not.toContain("cancelAttempt");
    expect(got.end).toEqual({ error: { code: "unavailable" } });
  }
});

// The new run is queued by then: its page says what it waits for and offers to stop that run.
it.each(["conflict", "unavailable"])("goes to the new run when the old one answers %s to being stopped", (code) => {
  expect(run({ ...base, stop: true }, { cancelAttempt: err({ code }) }).end).toEqual({ done: { id: "a-new" } });
});

it("stores the run's atoms when the project no longer lists its recipe", () => {
  const got = run(base, { getProject: ok({ recipes: [] }) });
  expect(names(got)).toEqual(["getProject", "createStructure", "createRecipe", "submitJob"]);
});

it("ends with what the project or the new atoms were refused with", () => {
  for (const [refused, o] of [["getProject", base], ["createStructure", { ...base, structure: { cell: [2, 2, 2] } as never }]] as const) {
    const got = run(o, { [refused]: err({ code: "unavailable" }) });
    expect(got.end).toEqual({ error: { code: "unavailable" } });
    expect(names(got)).toEqual([refused]);
  }
});
