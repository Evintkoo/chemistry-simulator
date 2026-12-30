import { expect, it } from "vitest";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { compareFlow } from "./compareFlow.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });
const error = { code: "not_found" as const, status: 404, traceId: "t", message: "gone", recoverable: false, issues: [] };
const list = { ...artifactListMd, artifacts: [] };
const rdf = { ...artifactListMd.artifacts[0]!, name: "rdf.bsar", shape: [1, 2] };

it("reads every run, then every rdf analysis", () => {
  const flow = compareFlow(["a", "b"], ["ra", "rb"]);
  const replies = [ok(attemptSucceeded), ok(list), ok(attemptSucceeded), ok(list)];
  expect(flow([])).toEqual({ effect: { call: "getAttempt", args: ["a"] } });
  expect(flow(replies.slice(0, 2))).toEqual({ effect: { call: "getAttempt", args: ["b"] } });
  expect(flow(replies)).toEqual({ effect: { call: "listArtifacts", args: ["ra"] } });
  replies.push(ok({ ...list, artifacts: [rdf] }), ok(Float64Array.from([1, 2])), ok(list));
  const done = flow(replies) as unknown as { done: { rdf: unknown[] } };
  expect(done.done.rdf).toHaveLength(2);
  expect(done.done.rdf[1]).toBeNull();
});

it("uses no rdf unless there is one per run, and stops on an error", () => {
  const flow = compareFlow(["a"], ["ra", "rb"]);
  expect(flow([ok(attemptSucceeded), ok(list)])).toMatchObject({ done: { rdf: [] } });
  expect(flow([{ ok: false, error }])).toEqual({ error });
});
