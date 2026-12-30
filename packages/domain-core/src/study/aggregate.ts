// The platform statistic over sweep replicas (D19): mean and 95% confidence interval.

export type Replicate = { n: number; mean: number | null; ci95: [number, number] | null };

const STEPS = 10000; // Simpson intervals, even

/** The 0.975 quantile of Student's t with `df` degrees of freedom (a positive integer). */
export function studentT975(df: number): number {
  if (!Number.isInteger(df) || df < 1) throw new RangeError("df must be a positive integer");
  // Γ((df+1)/2) / Γ(df/2), built up in steps of 2 from df = 1 or 2.
  let ratio = df % 2 === 1 ? 1 / Math.sqrt(Math.PI) : Math.sqrt(Math.PI) / 2;
  for (let k = df % 2 === 1 ? 1 : 2; k < df; k += 2) ratio *= (k + 1) / k;
  const scale = ratio / Math.sqrt(df * Math.PI);
  const density = (t: number) => scale * (1 + (t * t) / df) ** (-(df + 1) / 2);
  const cdf = (t: number) => {
    const h = t / STEPS;
    let sum = density(0) + density(t);
    for (let i = 1; i < STEPS; i++) sum += (i % 2 === 1 ? 4 : 2) * density(i * h);
    return 0.5 + (sum * h) / 3;
  };
  let low = 0;
  let high = 13; // the largest quantile, df = 1, is 12.71
  while (high - low > 1e-12) {
    const middle = (low + high) / 2;
    if (cdf(middle) < 0.975) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

export function replicate(values: number[]): Replicate {
  const n = values.length;
  if (n === 0) return { n, mean: null, ci95: null };
  const mean = values.reduce((sum, v) => sum + v, 0) / n;
  if (n === 1) return { n, mean, ci95: null };
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1);
  const half = studentT975(n - 1) * Math.sqrt(variance / n);
  return { n, mean, ci95: [mean - half, mean + half] };
}
