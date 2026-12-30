// Geometry of stored trajectory frames. Nothing is interpolated.
import { minImage, type Vec3 } from "./geometry.ts";

/** Positions as if the atoms had never been wrapped: x + image * L, per axis. */
export function unwrap(pos: Float64Array, images: Int32Array, cell: Vec3): Float64Array {
  const edges = [cell.x, cell.y, cell.z];
  return pos.map((x, i) => x + images[i]! * edges[i % 3]!);
}

export function distance(a: Vec3, b: Vec3, cell: Vec3, mode: "euclidean" | "minimum_image"): number {
  const d = mode === "minimum_image" ? minImage(a, b, cell) : { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  return Math.hypot(d.x, d.y, d.z);
}

/** The frame playback shows next; null stops it at the end, on a frame not loaded yet, or out of sight. */
export function nextFrame(s: {
  index: number;
  count: number;
  loaded: ReadonlySet<number>;
  playing: boolean;
  hidden: boolean;
}): number | null {
  const next = s.index + 1;
  return s.playing && !s.hidden && next < s.count && s.loaded.has(next) ? next : null;
}

export function frameCsv(ids: Uint32Array, positions: Float64Array): string {
  const rows = Array.from(ids, (id, i) => `${id},${positions[3 * i]},${positions[3 * i + 1]},${positions[3 * i + 2]}`);
  return ["id,x,y,z", ...rows].map((line) => `${line}\r\n`).join("");
}

/** A Monte Carlo move has no time. The shown time has 6 significant digits. */
export function frameLabel(sampler: "nve" | "mc_nvt", step: number, dt: number | null): { step: string; time: string | null } {
  if (sampler === "mc_nvt") return { step: `Move ${step}`, time: null };
  return { step: `Step ${step}`, time: dt === null ? null : `${Number((step * dt).toPrecision(6))} tau` };
}
