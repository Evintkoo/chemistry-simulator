import { describe, expect, it } from "vitest";
import type { AttemptState, ResultManifest, StudyResponse } from "@bstudio/contracts";
import { replicate } from "@bstudio/domain-core/study";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import { box, md, MATERIALS } from "../../../../../../packages/domain-core/src/recipe/fixtures.ts";
import { artifactListMd, recipeRevision, study as fixture } from "../../../../../../tests/web/fixtures.ts";
import type { Reply } from "../../../app/flow.ts";
import { frozen } from "../../../app/testModules.ts";
import { parseSweep, studyFlow, summariesFlow, sweepBlocked, sweepCells, sweepPreview } from "./sweep.ts";

const raw = (change: Record<string, string> = {}) => frozen({ temperatures: "1.0, 1.5", densities: "0.7,0.8", seeds: "11,12", ...change });
const ok = (value: unknown): Reply => ({ ok: true, value });

describe("parseSweep", () => {
  it("reads the three lists", () => {
    expect(parseSweep(raw())).toEqual({ ok: true, value: { temperatures: [1, 1.5], densities: [0.7, 0.8], seeds: [11, 12] } });
  });

  it.each([
    ["temperatures", ""], ["temperatures", "a"], ["densities", "1,,2"], ["seeds", "1.5"], ["seeds", "-1"], ["seeds", "3,3"],
  ])("rejects %s %j", (key, value) => {
    const got = parseSweep(raw({ [key]: value }));
    expect(got.ok ? [] : got.error.map((i) => i.path)).toEqual([`/${key}`]);
  });
});

it("blocks a grid that is too large for the study or the queue", () => {
  const queue = (queued: number) => ({ running: 0, queued, slots: 2, maxQueued: 64 as const });
  expect(sweepBlocked(64, queue(0), 64)).toBeNull();
  expect(sweepBlocked(65, queue(0), 64)).toContain("at most 64");
  expect(sweepBlocked(3, queue(61), 64)).toBeNull();
  expect(sweepBlocked(3, queue(62), 64)).toContain("room for 2");
});

it("previews every point, a refused one with its reason", () => {
  const input = md();
  const base = validateRecipe(box(2), input, MATERIALS, []);
  if (!base.ok) throw new Error(base.error.message);
  const rows = sweepPreview(base.value, box(2), { temperatures: [1], densities: [2 / 216, 1], seeds: [1] }, "p");
  expect(rows.map((r) => r.issue === null)).toEqual([true, false]);
  expect(rows[0]!.edge[0]).toBeCloseTo(6, 12);
  expect(rows[0]!.estimate?.memoryMib).toBeGreaterThan(0);
  expect(rows[1]!.edge[0]).toBeCloseTo(Math.cbrt(2), 12);
});

describe("sweepCells", () => {
  const template = fixture.points[0]!;
  const point = (index: number, seed: number, state: AttemptState, validity: "accepted" | "partial" | null) => ({
    index, label: { temperature: 1, density: 0.8, seed }, jobId: `j${index}`,
    attempt: { ...template.attempt, id: `a${index}`, state, validity },
  });
  const summary = (value: number) => ({ potential_mean: { value, units: "epsilon" } }) as unknown as ResultManifest["summary"];
  const make = (points: StudyResponse["points"]) => frozen({ ...fixture, points: structuredClone(points) });
  const summaries = new Map([["a0", summary(-5)], ["a1", summary(-7)], ["a2", summary(-100)], ["a3", summary(-100)], ["a4", summary(-100)]]);

  it("counts only succeeded and accepted points", () => {
    const study = make([
      point(0, 1, "succeeded", "accepted"), point(1, 2, "succeeded", "accepted"), point(2, 3, "failed", null),
      point(3, 4, "interrupted", null), point(4, 5, "succeeded", "partial"),
    ]);
    const [cell] = sweepCells(study, summaries, "potential_mean");
    expect(cell!.used).toBe(2);
    expect(cell!.excluded).toEqual([{ state: "failed", index: 2 }, { state: "interrupted", index: 3 }, { state: "succeeded", index: 4 }]);
    expect(cell!.stat).toEqual(replicate([-5, -7]));
  });

  it("shows no interval for one value and no mean for none", () => {
    expect(sweepCells(make([point(0, 1, "succeeded", "accepted")]), summaries, "potential_mean")[0]!.stat.ci95).toBeNull();
    expect(sweepCells(make([point(2, 1, "failed", null)]), summaries, "potential_mean")[0]!.stat.mean).toBeNull();
  });
});

it("reads the summary of every counted attempt", () => {
  const flow = summariesFlow(["a", "b"]);
  expect(flow([])).toEqual({ effect: { call: "listArtifacts", args: ["a"] } });
  expect(flow([ok(artifactListMd)])).toEqual({ effect: { call: "listArtifacts", args: ["b"] } });
  const done = flow([ok(artifactListMd), ok({ ...artifactListMd, manifest: null })]);
  expect("done" in done && [...done.done.keys()]).toEqual(["a"]);
});

it("creates the recipe, then the study, and ends at the study", () => {
  const input = md();
  const spec = { kind: "sweep" as const, temperatures: [1], densities: [0.8], seeds: [1] };
  const flow = studyFlow("p", input, spec, "key");
  expect(flow([])).toEqual({ effect: { call: "createRecipe", args: ["p", input] } });
  expect(flow([ok(recipeRevision)])).toEqual({
    effect: { call: "createStudy", args: [{ projectId: "p", recipeId: recipeRevision.id, ...spec }, { idempotencyKey: "key" }] },
  });
  expect(flow([ok(recipeRevision), ok(fixture)])).toEqual({ done: { to: `/materials/studies/${fixture.id}` } });
});

it("marks a cell whose run has too few blocks", () => {
  const study = { points: [{ index: 0, label: { temperature: 1, density: 0.8, seed: 1 }, attempt: { id: "a", state: "succeeded", validity: "accepted" } }] };
  const summaries = new Map([["a", { potential_mean: { value: -5, units: "epsilon" }, potential_blocks: { value: 1, units: "1" } }]]);
  expect(sweepCells(study as never, summaries as never, "potential_mean")[0]).toMatchObject({ settling: true });
});

it("stops when the study is refused, and takes no summary from a failed list", () => {
  const error = { code: "queue_full" as const, status: 429, traceId: "t", message: "full", recoverable: true, issues: [] };
  const spec = { kind: "sweep" as const, temperatures: [1], densities: [0.8], seeds: [1] };
  expect(studyFlow("p", md(), spec, "key")([ok(recipeRevision), { ok: false, error }])).toEqual({ error });
  expect(summariesFlow(["a"])([{ ok: false, error }])).toEqual({ error });
});
