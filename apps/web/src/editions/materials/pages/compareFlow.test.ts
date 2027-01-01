import { expect, it } from "vitest";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { compareFlow } from "./compareFlow.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });
const error = { code: "not_found" as const, status: 404, traceId: "t", message: "gone", recoverable: false, issues: [] };
const list = { ...artifactListMd, artifacts: [] };
const rdf = { ...artifactListMd.artifacts[0]!, name: "rdf.bsar", shape: [1, 2] };

it("reads every run, then every rdf analysis", () => {
  const flow = compareFlow(["a", "b"], new Map([["b", "rb"], ["a", "ra"]]));
  const replies = [ok(attemptSucceeded), ok(list), ok(attemptSucceeded), ok(list)];
  expect(flow([])).toEqual({ effect: { call: "getAttempt", args: ["a"] } });
  expect(flow(replies.slice(0, 2))).toEqual({ effect: { call: "getAttempt", args: ["b"] } });
  expect(flow(replies)).toEqual({ effect: { call: "getAttempt", args: ["ra"] } });
  replies.push(ok({ ...attemptSucceeded, validity: "partial" }));
  expect(flow(replies)).toEqual({ effect: { call: "listArtifacts", args: ["ra"] } });
  replies.push(ok({ ...list, artifacts: [rdf] }), ok(Float64Array.from([1, 2])), ok(attemptSucceeded), ok(list));
  const done = flow(replies) as unknown as { done: { rdf: ReadonlyMap<string, { validity: string }> } };
  // Keyed by the run, whatever order the runs or the pairs come in; "b" has no table.
  expect([...done.done.rdf.keys()]).toEqual(["a"]);
  expect(done.done.rdf.get("a")!.validity).toBe("partial");
});

it("ignores the rdf of an unticked run and an analysis of another run, and stops on an error", () => {
  const manifest = (sha256: string) => ({ ...artifactListMd.artifacts[0]!, name: "manifest.json", sha256 });
  const run = { ...list, artifacts: [manifest("mine")] };
  const analysed = { ...list, config: { inputs: [{ name: "run", sha256: "other" }] }, artifacts: [rdf] };
  const flow = compareFlow(["a"], new Map([["z", "rz"], ["a", "ra"]]));
  const replies = [ok(attemptSucceeded), ok(run), ok(attemptSucceeded), ok(analysed), ok(Float64Array.from([1, 2]))];
  const done = flow(replies) as unknown as { done: { rdf: ReadonlyMap<string, unknown> } };
  expect(done.done.rdf.size).toBe(0);
  expect(flow([{ ok: false, error }])).toEqual({ error });
});

it("does not hide a fault of its own as a failed read", () => {
  const thermo = { ...artifactListMd.artifacts.find((a) => a.name === "thermo.bsar")!, shape: [1, 5] };
  const broken = { ...artifactListMd, artifacts: [thermo], manifest: null };
  expect(() => compareFlow(["a"], new Map())([ok(attemptSucceeded), ok(broken), ok(new Float64Array(5))])).toThrow(TypeError);
});
