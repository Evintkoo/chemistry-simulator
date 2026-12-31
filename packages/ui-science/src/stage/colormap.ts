/**
 * Scalar colors: deep blue over a pale middle to amber. Lightness rises all the way, also for color blind
 * eyes, and the usual mass of values stays calm while the large ones stand out.
 */
export const STOPS = ["#2A4480", "#3F6BA6", "#849DB8", "#C4AD92", "#FFC450"] as const;

export type Rgb = [number, number, number];
export type Range = readonly [number, number];

export function hexRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const TABLE = STOPS.map(hexRgb);

/** Writes the color of `t` in [0,1] (clamped) into `out` at `at`. */
export function writeColor(t: number, out: Float32Array, at: number): void {
  const x = Math.min(Math.max(Number.isFinite(t) ? t : 0, 0), 1) * (TABLE.length - 1);
  const i = Math.min(Math.floor(x), TABLE.length - 2);
  const f = x - i;
  const a = TABLE[i]!;
  const b = TABLE[i + 1]!;
  for (let d = 0; d < 3; d += 1) out[at + d] = a[d]! + (b[d]! - a[d]!) * f;
}

/** The 2nd to 98th percentile, so that one hot atom does not flatten all others. */
export function scalarRange(values: ArrayLike<number>): Range {
  const sorted = Float32Array.from(values).filter((v) => Number.isFinite(v)).sort();
  if (sorted.length === 0) return [0, 1];
  const low = sorted[Math.floor(0.02 * (sorted.length - 1))]!;
  const high = sorted[Math.ceil(0.98 * (sorted.length - 1))]!;
  return high > low ? [low, high] : [low, low + 1];
}

/** Moves the shown range towards the new one, so that live colors do not flicker. */
export function easeRange(shown: Range | null, next: Range, amount = 0.15): Range {
  if (shown === null) return next;
  return [shown[0] + (next[0] - shown[0]) * amount, shown[1] + (next[1] - shown[1]) * amount];
}

export const gradientCss = () => `linear-gradient(to right, ${STOPS.join(", ")})`;
