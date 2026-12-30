import { expect, it } from "vitest";
import { artifactListRelax, jobList } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { analysisFlow } from "./formation.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });
const job = jobList.items[0]!;
const analyze = { ...job, attempt: { ...job.attempt, id: "a", action: "analyze" } };
const jobs = { items: [analyze], nextCursor: null };
const list = {
  ...artifactListRelax,
  config: {
    action: "analyze", definition: { kind: "vacancy_formation" },
    inputs: [{ name: "pristine", sha256: "p" }, { name: "vacancy", sha256: "v" }],
  },
};

it("reads the analyses of the project and picks the one of this pair", () => {
  const flow = analysisFlow("pid", "p", "v");
  expect(flow([])).toEqual({ effect: { call: "listJobs", args: [{ projectId: "pid" }] } });
  expect(flow([ok(jobs)])).toEqual({ effect: { call: "listArtifacts", args: ["a"] } });
  expect(flow([ok(jobs), ok(list)])).toEqual({ done: { attempt: analyze.attempt, list } });
  expect(analysisFlow("pid", "p", "other")([ok(jobs), ok(list)])).toEqual({ done: null });
});

it("reads every page of the project's runs, so an old energy is still found", () => {
  const flow = analysisFlow("pid", "p", "v");
  const first = { items: [], nextCursor: "c1" };
  expect(flow([ok(first)])).toEqual({ effect: { call: "listJobs", args: [{ projectId: "pid", cursor: "c1" }] } });
  expect(flow([ok(first), ok(jobs)])).toEqual({ effect: { call: "listArtifacts", args: ["a"] } });
  expect(flow([ok(first), ok(jobs), ok(list)])).toEqual({ done: { attempt: analyze.attempt, list } });
});
