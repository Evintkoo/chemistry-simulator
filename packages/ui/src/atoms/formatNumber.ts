export type NumberFormat = "auto" | "scientific";

/** `precision` counts significant digits. Keeps -0 and prints NaN and the infinities by name. */
export function formatNumber(value: number, o: { precision?: number; format?: NumberFormat } = {}): string {
  const precision = o.precision ?? 6;
  if (!Number.isFinite(value)) return String(value);
  const text =
    o.format === "scientific" ? value.toExponential(precision - 1) : String(Number(value.toPrecision(precision)));
  return Object.is(value, -0) ? `-${text}` : text;
}
