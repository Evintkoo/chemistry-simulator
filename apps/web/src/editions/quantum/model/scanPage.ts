// The study page: the study, the summary of every finished point and the rows of its table.
import type { ArtifactListResponse, AttemptState, CapabilitiesResponse, ResultManifest, StudyResponse, Validity, ValidityState } from "@bstudio/contracts";
import type { Connectivity } from "@bstudio/web-client";
import { gateAction, type Gate } from "../../../app/editionKit.ts";
import type { Flow } from "../../../app/flow.ts";
import { toDisplay } from "./elements.ts";
import { byDistance, canScan, pointEnergy, type Summaries } from "./scan.ts";

export type StudyData = { study: StudyResponse; summaries: Summaries };
export type ScanRow = {
  index: number; attemptId: string; distanceBohr: number; distanceAngstrom: number; state: AttemptState; validity: Validity | null;
  iterations: number | null; eTotal: number | null; href: string;
};

// A nonconverged run has a manifest too: its iteration count is shown.
const finished = (state: AttemptState) => state === "succeeded" || state === "nonconverged";
const TERMINAL: readonly AttemptState[] = ["succeeded", "failed", "cancelled", "interrupted", "nonconverged"];

export function studyFlow(studyId: string): Flow<StudyData> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    if (replies.length === 0) return { effect: { call: "getStudy", args: [studyId] } };
    const values = replies.map((r) => (r as { ok: true; value: unknown }).value);
    const study = values[0] as StudyResponse;
    const ids = study.points.filter((p) => finished(p.attempt.state)).map((p) => p.attempt.id);
    const next = ids[replies.length - 1];
    if (next !== undefined) return { effect: { call: "listArtifacts", args: [next] } };
    const summaries = new Map<string, ResultManifest["summary"]>();
    ids.forEach((id, i) => {
      const manifest = (values[i + 1] as ArtifactListResponse).manifest;
      if (manifest) summaries.set(id, manifest.summary);
    });
    return { done: { study, summaries } };
  };
}

/** Every 2 s while a point is not finished. */
export function studyPoll(r: { ok: boolean; value?: StudyData } | undefined): number | false {
  return r?.value?.study.points.some((p) => !TERMINAL.includes(p.attempt.state)) ? 2000 : false;
}

export function scanRows({ study, summaries }: StudyData): ScanRow[] {
  return byDistance(study.points).map((p) => {
    const iterations = summaries.get(p.attempt.id)?.iterations;
    return {
      index: p.index,
      attemptId: p.attempt.id,
      distanceBohr: p.label.distanceBohr!,
      distanceAngstrom: toDisplay(p.label.distanceBohr!, "angstrom"),
      state: p.attempt.state,
      validity: p.attempt.validity,
      iterations: iterations && !Array.isArray(iterations) ? iterations.value : null,
      eTotal: pointEnergy(p, summaries),
      href: `/quantum/runs/${p.attempt.id}`,
    };
  });
}

export function scanValidity(points: number, excluded: number): ValidityState {
  return excluded === 0 ? "accepted" : excluded === points ? "unavailable" : "partial";
}

/** Whether the run's molecule can be scanned and this server takes the jobs. */
export function scanStartGate(list: ArtifactListResponse | undefined, caps: CapabilitiesResponse | undefined, net: Connectivity): Gate {
  if (!list || !caps) return { enabled: false, reason: "Loading" };
  const atoms = (list.config as { structure: { atoms: { z: number }[] } }).structure.atoms;
  if (!canScan(atoms.map((a) => a.z))) return { enabled: false, reason: "Bond scan supports H2 only" };
  return gateAction(caps, "quantum", "scf", net);
}
