import { expect, it } from "vitest";
import { attemptRunning, attemptSucceeded, study } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { scanRows, studyFlow, studyPoll } from "./scanPage.ts";

const ok = (value: unknown): Reply => ({ ok: true, value });
const attempts = [
  { ...attemptSucceeded, id: "a" }, { ...attemptRunning, id: "b" }, { ...attemptSucceeded, id: "c", state: "nonconverged" as const },
];
const scan = { ...study, points: attempts.map((attempt, i) => ({ index: i, label: { distanceBohr: 3 - i }, jobId: attempt.jobId, attempt })) };
const list = (energy: number) => ({ manifest: { summary: { iterations: { value: 4, units: "1" }, e_total: { value: energy, units: "hartree" } } } });

it("reads the study, then each finished point", () => {
  const flow = studyFlow("s");
  expect(flow([])).toEqual({ effect: { call: "getStudy", args: ["s"] } });
  expect(flow([ok(scan)])).toEqual({ effect: { call: "listArtifacts", args: ["a"] } });
  expect(flow([ok(scan), ok(list(-1))])).toEqual({ effect: { call: "listArtifacts", args: ["c"] } });
  const end = flow([ok(scan), ok(list(-1)), ok(list(-2))]);
  if (!("done" in end)) throw new Error("not done");
  expect([...end.done.summaries.keys()]).toEqual(["a", "c"]);
  expect(scanRows(end.done).map((r) => [r.index, r.distanceBohr, r.iterations, r.eTotal])).toEqual([
    [2, 1, 4, null],
    [1, 2, null, null],
    [0, 3, 4, attempts[0]!.validity === "accepted" ? -1 : null],
  ]);
  expect(studyPoll({ ok: true, value: end.done })).toBe(2000);
});

it("stops at an error and stops polling when every point ended", () => {
  const error = { code: "not_found" as const, status: 404, traceId: null, message: "no", recoverable: false, issues: [] };
  expect(studyFlow("s")([{ ok: false, error }])).toEqual({ error });
  expect(studyPoll({ ok: true, value: { study: { ...scan, points: [scan.points[0]!] }, summaries: new Map() } })).toBe(false);
  expect(studyPoll(undefined)).toBe(false);
});
