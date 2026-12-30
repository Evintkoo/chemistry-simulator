/** Source indices to draw: everything within the budget, else `keep` plus an even sample of the rest. Sorted. */
export function decimate(total: number, budget: number, keep: ReadonlySet<number>): Uint32Array {
  if (total <= budget) return Uint32Array.from({ length: total }, (_, i) => i);
  const kept = [...keep].filter((i) => i >= 0 && i < total);
  const rest: number[] = [];
  for (let i = 0; i < total; i += 1) if (!keep.has(i)) rest.push(i);
  const slots = Math.min(Math.max(budget - kept.length, 0), rest.length);
  const sample = Array.from({ length: slots }, (_, i) => rest[Math.floor((i * rest.length) / slots)]!);
  return Uint32Array.from([...kept, ...sample]).sort();
}
