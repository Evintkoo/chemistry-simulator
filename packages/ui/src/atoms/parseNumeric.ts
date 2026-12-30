export type NumericParse =
  | { kind: "ok"; value: number }
  | { kind: "empty" }
  | { kind: "incomplete" }
  | { kind: "invalid" }
  | { kind: "non_finite" }
  | { kind: "out_of_range"; value: number };

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const INCOMPLETE = /^[+-]?(\.?|(\d+(\.\d*)?|\.\d+)[eE][+-]?)$/;
const NON_FINITE = /^(NaN|[+-]?Infinity)$/;

/** Reads what the user typed without changing it. */
export function parseNumeric(raw: string, limits?: { min?: number; max?: number }): NumericParse {
  if (raw === "") return { kind: "empty" };
  if (NON_FINITE.test(raw)) return { kind: "non_finite" };
  if (INCOMPLETE.test(raw)) return { kind: "incomplete" };
  if (!NUMBER.test(raw)) return { kind: "invalid" };
  const value = Number(raw);
  if (!Number.isFinite(value)) return { kind: "non_finite" };
  if (value < (limits?.min ?? -Infinity) || value > (limits?.max ?? Infinity)) return { kind: "out_of_range", value };
  return { kind: "ok", value };
}
