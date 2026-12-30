/** Picking atoms with a ray, and distances and angles between them. */
import type { Vec3 } from "./types.ts";

/** Index of the nearest sphere the ray hits, or -1. `direction` has length 1. */
export function pickAtom(origin: Vec3, direction: Vec3, positions: ArrayLike<number>, radius: ArrayLike<number>): number {
  let best = -1;
  let nearest = Infinity;
  for (let i = 0; i < radius.length; i += 1) {
    const x = positions[3 * i]! - origin[0];
    const y = positions[3 * i + 1]! - origin[1];
    const z = positions[3 * i + 2]! - origin[2];
    const along = x * direction[0] + y * direction[1] + z * direction[2];
    const miss = x * x + y * y + z * z - along * along - radius[i]! * radius[i]!;
    if (miss > 0) continue;
    const hit = along - Math.sqrt(-miss);
    if (hit > 0 && hit < nearest) {
      nearest = hit;
      best = i;
    }
  }
  return best;
}

/** From atom `a` to atom `b`, to the nearest image in a periodic cell. */
export function separation(positions: ArrayLike<number>, a: number, b: number, box: Vec3 | null): Vec3 {
  const d = [0, 1, 2].map((k) => {
    let step = positions[3 * b + k]! - positions[3 * a + k]!;
    if (box !== null) step -= box[k]! * Math.round(step / box[k]!);
    return step;
  });
  return [d[0]!, d[1]!, d[2]!];
}

/** The distance for two atoms, the angle in degrees at the middle one for three. */
export function measure(
  positions: ArrayLike<number>,
  picked: readonly number[],
  box: Vec3 | null,
): { kind: "distance" | "angle"; value: number } | null {
  if (picked.length === 2) return { kind: "distance", value: Math.hypot(...separation(positions, picked[0]!, picked[1]!, box)) };
  if (picked.length !== 3) return null;
  const u = separation(positions, picked[1]!, picked[0]!, box);
  const v = separation(positions, picked[1]!, picked[2]!, box);
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
  return { kind: "angle", value: (Math.acos(Math.min(Math.max(cos, -1), 1)) * 180) / Math.PI };
}
