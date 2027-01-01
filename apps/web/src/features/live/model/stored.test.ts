import { expect, it } from "vitest";
import { ok } from "@bstudio/domain-core";
import { rangeOf, storedFlow } from "./stored.ts";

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

it("reads the trace of an electronic run", () => {
  const scf = { artifacts: [artifact("scf_trace.bsar", [2, 2])], manifest: { summary: { trace_columns: ["iter", "e_total"] } } } as never;
  const got = run(scf, { "scf_trace.bsar": new Float64Array([1, -74, 2, -75]) });
  if (!("done" in got)) throw new Error("not done");
  expect(got.done.curves!.y.map((c) => c.id)).toEqual(["e_total"]);
});

it("leaves the fastest and slowest hundredth out of the colour range, so one outlier does not wash it out", () => {
  const speeds = Float32Array.from({ length: 1000 }, (_, i) => 1 + (i % 100) / 100);
  speeds[7] = 40;
  speeds[8] = 0;
  speeds[9] = Number.NaN;
  const [low, high] = rangeOf(speeds);
  expect(low).toBeCloseTo(1, 1);
  expect(high).toBeCloseTo(1.99, 1);
  expect(high).toBeLessThan(2);
});

it("ends with the first file that cannot be read, passes over files without rows and needs the column names", () => {
  const files = { artifacts: [artifact("thermo.bsar", [2, 2]), { id: "x", name: "speeds.bsar", shape: null }], manifest: null } as never;
  expect(storedFlow(files)([{ ok: false, error: { code: "unavailable" } } as never])).toEqual({ error: { code: "unavailable" } });
  expect(run(files, { "thermo.bsar": new Float64Array([0, 1, 2, 3]) })).toEqual({ done: { curves: null, steps: null, speeds: null } });
});
