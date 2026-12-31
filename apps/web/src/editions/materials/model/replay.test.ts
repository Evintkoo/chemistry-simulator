import { expect, it } from "vitest";
import { ok } from "@bstudio/domain-core";
import { rangeOf, storedFlow } from "./replay.ts";

const artifact = (name: string, shape: number[]) => ({ id: name, name, shape });
const list = (...artifacts: ReturnType<typeof artifact>[]) =>
  ({ artifacts, manifest: { summary: { thermo_columns: ["step", "total"] } } }) as never;

function run(of: never, rows: Record<string, ArrayLike<number>>) {
  const replies: never[] = [];
  for (;;) {
    const step = storedFlow(of)(replies);
    if (!("effect" in step)) return step;
    replies.push(ok(rows[(step.effect.args[0] as { name: string }).name]) as never);
  }
}

it("reads the curves, the frame steps and the speeds with one range over all frames", () => {
  const got = run(list(artifact("thermo.bsar", [2, 2]), artifact("steps.bsar", [2]), artifact("speeds.bsar", [2, 2])), {
    "thermo.bsar": new Float64Array([0, 5, 10, 6]), "steps.bsar": new Uint32Array([0, 10]), "speeds.bsar": new Float32Array([1, 4, 2, 0.5]),
  });
  expect(got).toMatchObject({ done: { speeds: { atoms: 2, range: [0.5, 4] } } });
  if (!("done" in got)) throw new Error("not done");
  expect(Array.from(got.done.curves!.y[0]!.values as Float64Array)).toEqual([5, 6]);
});

it("has no speeds for a run made before they were stored", () => {
  expect(run(list(artifact("steps.bsar", [1])), { "steps.bsar": new Uint32Array([0]) })).toMatchObject({ done: { curves: null, speeds: null } });
});

it("gives an empty set of numbers a range of nothing", () => {
  expect(rangeOf([])).toEqual([0, 0]);
});
