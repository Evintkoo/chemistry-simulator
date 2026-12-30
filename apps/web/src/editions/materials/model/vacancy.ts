// The vacancy study: when a formation energy may be computed, and what moved.
import type { AttemptState, RunConfig, StudyResponse } from "@bstudio/contracts";
import { minImage, type Vec3 } from "./geometry.ts";

export const FORMATION_KEY = "vacancy_formation_energy"; // plan 02 Task 15, units epsilon

export type VacancyReady = { ready: true; pristine: string; vacancy: string } | { ready: false; reason: string };

const PENDING: readonly AttemptState[] = ["queued", "starting", "running", "cancelling", "finalizing"];

export function vacancyReady(study: StudyResponse): VacancyReady {
  const ids: string[] = [];
  for (const [flag, name] of ["pristine", "vacancy"].entries()) {
    const point = study.points.find((p) => p.label.vacancy === flag);
    if (!point) return { ready: false, reason: `The study has no ${name} point` };
    const { state, validity, id } = point.attempt;
    if (state === "nonconverged") return { ready: false, reason: `Relaxation did not converge (${name})` };
    if (PENDING.includes(state)) return { ready: false, reason: `The ${name} relaxation is still ${state}` };
    if (state !== "succeeded") return { ready: false, reason: `The ${name} relaxation is ${state}` };
    if (validity !== "accepted") return { ready: false, reason: `The ${name} relaxation is not accepted` };
    ids.push(id);
  }
  return { ready: true, pristine: ids[0]!, vacancy: ids[1]! };
}

export type RelaxFrame = { ids: Uint32Array; positions: Float64Array }; // ids.bsar [N], positions.bsar [N,3]

export type Displacement = { id: number; distance: number; displacement: number };

/**
 * For every atom both frames hold, matched by id: how far it moved (`displacement`) and how far it sat from
 * the removed atom in the pristine frame (`distance`), both by minimum image.
 */
export function displacements(pristine: RelaxFrame, vacancy: RelaxFrame, cell: Vec3): Displacement[] {
  const at = (frame: RelaxFrame, row: number): Vec3 =>
    ({ x: frame.positions[3 * row]!, y: frame.positions[3 * row + 1]!, z: frame.positions[3 * row + 2]! });
  const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
  const rows = new Map(Array.from(vacancy.ids, (id, row) => [id, row]));
  const removed = pristine.ids.findIndex((id) => !rows.has(id));
  if (removed < 0) return [];
  const site = at(pristine, removed);
  return Array.from(pristine.ids, (id, row) => ({ id, row })).flatMap(({ id, row }) => {
    const other = rows.get(id);
    if (other === undefined) return [];
    const before = at(pristine, row);
    return [{ id, distance: length(minImage(site, before, cell)), displacement: length(minImage(before, at(vacancy, other), cell)) }];
  });
}

/** The newest analyze run made from exactly these two input manifests. */
export function findFormation(candidates: readonly { attemptId: string; createdAt: string; config: RunConfig }[],
  pristineSha256: string, vacancySha256: string): string | null {
  const matches = candidates.filter(({ config }) => {
    if (config.action !== "analyze" || config.definition.kind !== "vacancy_formation") return false;
    const has = (name: string, sha256: string) => config.inputs.some((i) => i.name === name && i.sha256 === sha256);
    return has("pristine", pristineSha256) && has("vacancy", vacancySha256);
  });
  return matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.attemptId ?? null;
}
