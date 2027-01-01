import { expect, it } from "vitest";
import { artifactListRelax } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { geometryTable, relaxFlow, traceTable } from "./relax.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });
// The stored names are the manifest paths.
const list = artifactListRelax;
const named = (name: string) => list.artifacts.find((a) => a.name === name)!;

it("reads the trace, the ids and the positions", () => {
  const flow = relaxFlow("a");
  const trace = Float64Array.from([0, -1, 0.5, 1, -2, 0.25]);
  const ids = Uint32Array.from([1, 2]);
  const positions = Float64Array.from([0, 0, 0, 1, 1, 1]);
  expect(flow([])).toEqual({ effect: { call: "listArtifacts", args: ["a"] } });
  expect(flow([ok(list)])).toEqual({ effect: { call: "rows", args: [named("relax_trace.bsar"), 0, 500] } });
  expect(flow([ok(list), ok(trace)])).toEqual({ effect: { call: "rows", args: [named("ids.bsar"), 0, 4] } });
  expect(flow([ok(list), ok(trace), ok(ids)])).toEqual({ effect: { call: "rows", args: [named("positions.bsar"), 0, 4] } });
  const done = flow([ok(list), ok(trace), ok(ids), ok(positions)]);
  if (!("done" in done)) throw new Error("expected done");
  expect(done.done.frame).toEqual({ ids, positions });
  expect(done.done.trace).toEqual(traceTable(["step", "energy", "max_force"], trace));
});

it("gives the units of the columns", () => {
  const table = traceTable(["step", "energy", "max_force"], Float64Array.from([3, -4, 0.5]));
  expect([table.x, ...table.y].map((c) => c.unit)).toEqual(["", "ε", "ε/σ"]);
  expect(geometryTable({ ids: Uint32Array.from([7]), positions: Float64Array.from([1, 2, 3]) }).y.map((c) => c.values)).toEqual([[1], [2], [3]]);
});

it("asks for no rows of an artifact that has no shape", () => {
  const ids = { ...named("ids.bsar"), shape: null };
  expect(relaxFlow("a")([ok({ ...list, artifacts: [ids] })])).toEqual({ effect: { call: "rows", args: [ids, 0, 0] } });
});
