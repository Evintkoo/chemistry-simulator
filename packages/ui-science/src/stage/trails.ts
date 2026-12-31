/** Short trails behind the fast atoms: where they were in the last few states. */
import type { Segment } from "./ribbons.ts";

export const TRAIL_STATES = 8;
const MAX_ATOMS = 500;
/** A longer step is a jump across the cell, not a path. */
const MAX_STEP = 1.5;

/** The atoms worth a trail: all of a small system, else the fastest seventh. */
export function fastAtoms(count: number, speed: ArrayLike<number> | null): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  if (count <= 64 || speed === null) return all.slice(0, MAX_ATOMS);
  return all.sort((a, b) => speed[b]! - speed[a]!).slice(0, Math.min(Math.ceil(count / 7), MAX_ATOMS));
}

/** `history` runs from the oldest state to the newest; `now` is where the atoms are drawn. */
export function trailSegments(history: readonly Float32Array[], now: Float32Array, atoms: readonly number[]): Segment[] {
  const segments: Segment[] = [];
  const path = [...history, now];
  for (const i of atoms) {
    for (let k = 1; k < path.length; k += 1) {
      const from = path[k - 1]!.subarray(3 * i, 3 * i + 3);
      const to = path[k]!.subarray(3 * i, 3 * i + 3);
      const length = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!);
      if (length > MAX_STEP || length < 1e-4) continue;
      segments.push({ from, to, alpha: [(0.55 * (k - 1)) / (path.length - 1), (0.55 * k) / (path.length - 1)] });
    }
  }
  return segments;
}
