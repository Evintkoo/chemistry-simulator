// Where the points of a small live chart go. y runs from 0 at the top to 1 at the bottom. Pure.
export type ChartSeries = { readonly id: string; readonly label: string; readonly values: ArrayLike<number | null> };
/** "shared": the range of all series. "zero": the same, starting at zero. "log": powers of ten of the size.
 *  "around": the range with a margin, at least a fifth of the values' size, so that noise stays looking small. */
export type Scale = "shared" | "zero" | "log" | "around";
export type ChartLayout = {
  readonly low: number | null;
  readonly high: number | null;
  readonly paths: readonly { readonly id: string; readonly points: readonly ([number, number] | null)[] }[];
};

export function chartLayout(series: readonly ChartSeries[], scale: Scale): ChartLayout {
  const read = (v: number | null): number | null =>
    v === null || !Number.isFinite(v) || (scale === "log" && v === 0) ? null : scale === "log" ? Math.abs(v) : v;
  const all = series.flatMap((s) => Array.from(s.values, read)).filter((v) => v !== null);
  if (all.length === 0) return { low: null, high: null, paths: series.map((s) => ({ id: s.id, points: Array.from(s.values, () => null) })) };
  let low = Math.min(...all);
  let high = Math.max(...all);
  if (scale === "zero") low = Math.min(0, low);
  if (scale === "around") {
    const middle = (low + high) / 2;
    const half = Math.max((high - low) / 2 * 1.2, Math.abs(middle) * 0.1, 1e-12);
    [low, high] = [middle - half, middle + half];
  }
  if (scale === "log") {
    low = 10 ** Math.floor(Math.log10(low));
    high = 10 ** Math.ceil(Math.log10(high));
  }
  const at = (v: number) => (scale === "log" ? Math.log10(v) : v);
  const span = at(high) - at(low);
  return {
    low,
    high,
    paths: series.map((s) => ({
      id: s.id,
      points: Array.from(s.values, (raw, i): [number, number] | null => {
        const v = read(raw);
        if (v === null) return null;
        const x = s.values.length === 1 ? 1 : i / (s.values.length - 1);
        return [x, span === 0 ? 0.5 : 1 - (at(v) - at(low)) / span];
      }),
    })),
  };
}
