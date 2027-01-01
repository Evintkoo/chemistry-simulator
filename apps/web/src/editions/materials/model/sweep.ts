// Sweeps over temperature, density and seed, and the statistic of their replicas (D19).
import type {
  AttemptState, CapabilitiesResponse, CanonicalStructure, ResultManifest, StudyRequest, StudyResponse, ArtifactListResponse, Issue,
  RecipeInput, RecipeRevision, ResourceEstimate,
} from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import { estimateResources, type ValidatedRecipe } from "@bstudio/domain-core/recipe";
import { planStudy, replicate } from "@bstudio/domain-core/study";
import type { Flow } from "../../../app/flow.ts";
import { settling } from "../../../features/results/model/summary.ts";
import { toNumber } from "./latticeForm.ts";

export type SweepRaw = { temperatures: string; densities: string; seeds: string };
export type SweepValues = { temperatures: number[]; densities: number[]; seeds: number[] };

export function parseSweep(r: SweepRaw): Result<SweepValues, readonly Issue[]> {
  const issues: Issue[] = [];
  const list = (key: keyof SweepRaw, valid: (v: number) => boolean, rule: string): number[] => {
    const values = r[key].split(",").map(toNumber);
    const report = (message: string) => issues.push({ path: `/${key}`, code: "invalid_value", message: `${key}: ${message}` });
    if (!values.every((v) => Number.isFinite(v) && valid(v))) report(`give ${rule}, separated by commas`);
    else if (new Set(values).size !== values.length) report("each value may appear once");
    return values;
  };
  const temperatures = list("temperatures", (v) => v > 0, "positive numbers");
  const densities = list("densities", (v) => v > 0, "positive numbers");
  const seeds = list("seeds", (v) => Number.isSafeInteger(v) && v >= 0, "whole numbers of at least 0");
  return issues.length > 0 ? err(issues) : ok({ temperatures, densities, seeds });
}

export function sweepBlocked(points: number, queue: CapabilitiesResponse["queue"], maxPoints: number): string | null {
  if (points > maxPoints) return `A study has at most ${maxPoints} points, not ${points}`;
  const room = queue.maxQueued - queue.queued;
  return points > room ? `The queue has room for ${room} more runs, not ${points}` : null;
}

export type PreviewRow = { temperature: number; density: number; seed: number; edge: readonly number[]; issue: string | null; estimate: ResourceEstimate | null };

/** Every point of the grid, each checked on its own so that one refused point does not hide the others. */
export function sweepPreview(base: ValidatedRecipe, s: CanonicalStructure, v: SweepValues, projectId: string): PreviewRow[] {
  const solid = s as { cell: number[]; atoms: { ids: number[] } };
  const current = solid.atoms.ids.length / (solid.cell[0]! * solid.cell[1]! * solid.cell[2]!);
  return v.temperatures.flatMap((temperature) => v.densities.flatMap((density) => v.seeds.map((seed): PreviewRow => {
    const edge = solid.cell.map((x) => x * Math.cbrt(current / density));
    const got = planStudy(base, s, { projectId, recipeId: "", kind: "sweep", temperatures: [temperature], densities: [density], seeds: [seed] });
    return got.ok
      ? { temperature, density, seed, edge, issue: null, estimate: estimateResources(got.value[0]!.recipe) }
      : { temperature, density, seed, edge, issue: got.error.message, estimate: null };
  })));
}

export type StudySpec = StudyRequest extends infer R ? R extends StudyRequest ? Omit<R, "projectId" | "recipeId"> : never : never;

export function studyFlow(projectId: string, input: RecipeInput, spec: StudySpec, intentKey: string): Flow<{ to: string }> {
  return (replies) => {
    const [recipe, study] = replies;
    if (!recipe) return { effect: { call: "createRecipe", args: [projectId, input] } };
    if (!recipe.ok) return { error: recipe.error };
    if (!study) {
      const body = { projectId, recipeId: (recipe.value as RecipeRevision).id, ...spec };
      return { effect: { call: "createStudy", args: [body, { idempotencyKey: intentKey }] } };
    }
    if (!study.ok) return { error: study.error };
    return { done: { to: `/materials/studies/${(study.value as StudyResponse).id}` } };
  };
}

type Point = StudyResponse["points"][number];
export const counted = (p: Point): boolean => p.attempt.state === "succeeded" && p.attempt.validity === "accepted";

/** The result summary of every counted attempt, by attempt id. */
export function summariesFlow(attemptIds: readonly string[]): Flow<ReadonlyMap<string, ResultManifest["summary"]>> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const next = attemptIds[replies.length];
    if (next !== undefined) return { effect: { call: "listArtifacts", args: [next] } };
    return {
      done: new Map(replies.flatMap((r, i) => {
        // A failed read ended the flow above.
        const { manifest } = (r as { value: ArtifactListResponse }).value;
        return manifest ? [[attemptIds[i]!, manifest.summary] as const] : [];
      })),
    };
  };
}

export type SweepCell = {
  temperature: number; density: number; used: number; excluded: { state: AttemptState; index: number }[]; stat: ReturnType<typeof replicate>;
  /** A run of this cell has too few blocks for its mean to be relied on. */
  settling?: boolean;
};

export function sweepCells(study: StudyResponse, summaries: ReadonlyMap<string, ResultManifest["summary"]>, key: string): SweepCell[] {
  const cells = new Map<string, { temperature: number; density: number; values: number[]; excluded: SweepCell["excluded"] }>();
  for (const point of study.points) {
    const temperature = point.label.temperature!;
    const density = point.label.density!;
    const id = `${temperature} ${density}`;
    const cell = cells.get(id) ?? { temperature, density, values: [], excluded: [] };
    cells.set(id, cell);
    const entry = counted(point) ? (summaries.get(point.attempt.id) as Record<string, { value?: number }> | undefined)?.[key] : undefined;
    if (entry?.value === undefined) cell.excluded.push({ state: point.attempt.state, index: point.index });
    else cell.values.push(entry.value);
  }
  const unsettled = (cell: { temperature: number; density: number }) => study.points.some((p) =>
    p.label.temperature === cell.temperature && p.label.density === cell.density && counted(p)
    && settling(key, (name) => (summaries.get(p.attempt.id) as Record<string, { value?: number }> | undefined)?.[name]?.value));
  return [...cells.values()].map(({ values, ...cell }) =>
    ({ ...cell, used: values.length, stat: replicate(values), ...(unsettled(cell) ? { settling: true } : {}) }));
}
