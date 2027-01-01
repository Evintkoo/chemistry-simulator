import { describe, expect, it } from "vitest";
import type { AttemptState, RunConfig, StudyResponse } from "@bstudio/contracts";
import { study as fixture } from "../../../../../../tests/web/fixtures.ts";
import { frozen } from "../../../app/testModules.ts";
import { displacements, findFormation, FORMATION_KEY, vacancyReady } from "./vacancy.ts";

const template = fixture.points[0]!.attempt;
const point = (vacancy: 0 | 1, state: AttemptState = "succeeded", validity: "accepted" | "partial" | null = "accepted") => ({
  index: vacancy, label: { vacancy }, jobId: `j${vacancy}`, attempt: { ...template, id: `a${vacancy}`, state, validity },
});
const study = (...points: StudyResponse["points"]) => frozen({ ...fixture, kind: "vacancy" as const, points: structuredClone(points) });

it("uses the plan 02 summary name", () => {
  expect(FORMATION_KEY).toBe("vacancy_formation_energy");
});

describe("vacancyReady", () => {
  it("takes the ids by label, not by order", () => {
    expect(vacancyReady(study(point(1), point(0)))).toEqual({ ready: true, pristine: "a0", vacancy: "a1" });
  });

  it.each<[string, StudyResponse, string]>([
    ["missing", study(point(0)), "no vacancy point"],
    ["running", study(point(0), point(1, "running", null)), "still running"],
    ["failed", study(point(0, "failed", null), point(1)), "pristine relaxation is failed"],
    ["partial", study(point(0), point(1, "succeeded", "partial")), "not accepted"],
    ["nonconverged", study(point(0), point(1, "nonconverged", "partial")), "Relaxation did not converge"],
  ])("is not ready when a point is %s", (_, given, reason) => {
    const got = vacancyReady(given);
    expect(got.ready ? "" : got.reason).toContain(reason);
  });
});

it("matches atoms by id across the periodic boundary", () => {
  const cell = { x: 10, y: 20, z: 40 };
  // Atom 2 is removed; atom 3 moves 0.1 across x = 0; the vacancy frame lists the atoms in another order.
  const pristine = { ids: Uint32Array.from([1, 2, 3]), positions: Float64Array.from([3, 4, 0, 0, 0, 0, 9.95, 0, 0]) };
  const vacancy = { ids: Uint32Array.from([3, 1]), positions: Float64Array.from([0.05, 0, 0, 3, 4, 0]) };
  const got = displacements(pristine, vacancy, cell);
  expect(got.map((d) => d.id)).toEqual([1, 3]);
  expect(got[0]).toEqual({ id: 1, distance: 5, displacement: 0 });
  expect(got[1]!.displacement).toBeCloseTo(0.1, 12);
  expect(got[1]!.distance).toBeCloseTo(0.05, 12);
});

it("finds the newest analysis of exactly these inputs", () => {
  const config = (pristine: string, vacancy: string) => ({
    action: "analyze", definition: { kind: "vacancy_formation" },
    inputs: [{ name: "pristine", sha256: pristine }, { name: "vacancy", sha256: vacancy }],
  }) as unknown as RunConfig;
  const candidates = frozen([
    { attemptId: "old", createdAt: "2026-12-30T10:00:00Z", config: config("p", "v") },
    { attemptId: "other", createdAt: "2026-12-30T12:00:00Z", config: config("p", "w") },
    { attemptId: "new", createdAt: "2026-12-30T11:00:00Z", config: config("p", "v") },
  ]);
  expect(findFormation(candidates, "p", "v")).toBe("new");
  expect(findFormation(candidates, "v", "p")).toBeNull();
});

it("has nothing to compare when no atom was removed, and skips runs that are no vacancy analysis", () => {
  const frame = { ids: Uint32Array.from([1]), positions: Float64Array.from([0, 0, 0]) } as unknown as Parameters<typeof displacements>[0];
  expect(displacements(frame, frame, { x: 1, y: 1, z: 1 })).toEqual([]);
  const other = { attemptId: "a", createdAt: "2026", config: { action: "md" } as unknown as Parameters<typeof findFormation>[0][number]["config"] };
  expect(findFormation([other], "p", "v")).toBeNull();
});
