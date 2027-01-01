import { expect, it } from "vitest";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { compareFlow } from "./comparePage.ts";

const list: Reply = { ok: true, value: { config: { method: "rhf", basis: { name: "sto-3g", version: "1" } }, manifest: { limitations: ["gas phase"] } } };

it("lists the artifacts of each run once and merges the limitations", () => {
  const flow = compareFlow(comparison);
  const replies: Reply[] = [];
  for (const { attemptId } of comparison.series) {
    expect(flow(replies)).toEqual({ effect: { call: "listArtifacts", args: [attemptId] } });
    replies.push(list);
  }
  expect(flow(replies)).toMatchObject({ done: { limitations: ["gas phase"], differences: comparison.differences } });
});

it("stops at an error", () => {
  const error = { code: "not_found" as const, status: 404, traceId: null, message: "no", recoverable: false, issues: [] };
  expect(compareFlow(comparison)([{ ok: false, error }])).toEqual({ error });
});

it("has no limitations from a run that stored no manifest", () => {
  const replies: Reply[] = comparison.series.map(() => ({ ok: true as const, value: { config: {}, manifest: null } }));
  const end = compareFlow(comparison)(replies);
  expect("done" in end && end.done.limitations).toEqual([]);
});
