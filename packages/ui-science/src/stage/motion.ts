/** Smooth motion between two states, the short way round a periodic cell. */
import type { Vec3 } from "./types.ts";

/** A larger step than this is not motion: the atom is put there at once. */
export const MAX_GLIDE = 1.5;

/** Fills `delta` with the displacement from `from` to `to`; atoms that moved too far start at `to`. */
export function planMotion(from: Float32Array, to: Float32Array, delta: Float32Array, box: Vec3 | null): void {
  for (let i = 0; i < to.length; i += 3) {
    let length = 0;
    for (let d = 0; d < 3; d += 1) {
      let step = to[i + d]! - from[i + d]!;
      if (box !== null) step -= box[d]! * Math.round(step / box[d]!);
      delta[i + d] = step;
      length += step * step;
    }
    if (length > MAX_GLIDE * MAX_GLIDE) {
      for (let d = 0; d < 3; d += 1) {
        from[i + d] = to[i + d]!;
        delta[i + d] = 0;
      }
    }
  }
}

/** Positions at `t` in [0,1], wrapped into the cell. */
export function moveAtoms(from: Float32Array, delta: Float32Array, t: number, out: Float32Array, box: Vec3 | null): void {
  if (box === null) {
    for (let i = 0; i < out.length; i += 1) out[i] = from[i]! + delta[i]! * t;
    return;
  }
  for (let i = 0; i < out.length; i += 1) {
    const length = box[i % 3]!;
    let x = from[i]! + delta[i]! * t;
    if (x < 0) x += length;
    else if (x >= length) x -= length;
    out[i] = x;
  }
}

/**
 * A glide never takes longer than the last gap between frames: the picture then trails the engine by
 * one frame at most, also right after it speeds up.
 */
export function glideTime(interval: number, gap: number): number {
  return Math.min(interval, Math.max(gap, 16));
}

/** The pace of the frames: the running mean of the time between frames. */
export function frameInterval(previous: number, gap: number): number {
  const clamped = Math.min(Math.max(gap, 16), 700);
  return previous === 0 ? clamped : previous * 0.7 + clamped * 0.3;
}
