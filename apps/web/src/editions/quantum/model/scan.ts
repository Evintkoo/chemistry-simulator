// The H2 bond scan: the distances asked for and the curve of the points that may be trusted.
import type { Issue, ResultManifest, SeriesTable, StudyResponse } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import { BOHR_IN_ANGSTROM, type LengthUnit } from "./elements.ts";

export type RelativeTo = "none" | "minimum";
export type ScanPoint = StudyResponse["points"][number];
export type Summaries = ReadonlyMap<string, ResultManifest["summary"]>;

const MAX_DISTANCES = 64;
const MIN_DISTANCE_BOHR = 0.1;

export function parseDistances(raw: string, unit: LengthUnit): Result<number[], readonly Issue[]> {
  const fail = (message: string) => err([{ path: "/distancesBohr", code: "invalid_value", message }]);
  const words = raw.split(/[\s,;]+/).filter((w) => w !== "");
  if (words.length < 1 || words.length > MAX_DISTANCES) return fail(`Enter 1 to ${MAX_DISTANCES} distances`);
  const distances = words.map((w) => (unit === "bohr" ? Number(w) : Number(w) / BOHR_IN_ANGSTROM));
  if (!distances.every((d) => Number.isFinite(d) && d > MIN_DISTANCE_BOHR)) {
    return fail(`Every distance must be a number above ${MIN_DISTANCE_BOHR} bohr`);
  }
  if (new Set(distances).size !== distances.length) return fail("Each distance may be given once");
  return ok(distances);
}

export function canScan(zs: readonly number[]): boolean {
  return zs.length === 2 && zs.every((z) => z === 1);
}

export const byDistance = (points: readonly ScanPoint[]): ScanPoint[] =>
  [...points].sort((a, b) => a.label.distanceBohr! - b.label.distanceBohr!);

/** The total energy of a point that succeeded and was accepted; `null` for every other point. */
export function pointEnergy(point: ScanPoint, summaries: Summaries): number | null {
  if (point.attempt.state !== "succeeded" || point.attempt.validity !== "accepted") return null;
  const entry = summaries.get(point.attempt.id)?.e_total;
  return entry && !Array.isArray(entry) ? entry.value : null;
}

/** Points sorted by distance, so that only true neighbours are joined; an untrusted point stays as a gap. */
export function scanSeries(study: StudyResponse, summaries: Summaries, relativeTo: RelativeTo): { table: SeriesTable; excluded: number } {
  const points = byDistance(study.points);
  const energies = points.map((p) => pointEnergy(p, summaries));
  const trusted = energies.filter((e): e is number => e !== null);
  let label = "E_total";
  let values = energies;
  if (relativeTo === "minimum") {
    const minimum = Math.min(...trusted);
    const at = energies.indexOf(minimum);
    label = at < 0 ? "no reference point" : `E - E(point ${points[at]!.index + 1})`;
    values = energies.map((e) => (e === null ? null : e - minimum));
  }
  return {
    table: {
      x: { id: "distance", label: "H-H distance", unit: "bohr", values: points.map((p) => p.label.distanceBohr!) },
      y: [{ id: "e_total", label, unit: "hartree", values }],
    },
    excluded: energies.length - trusted.length,
  };
}
