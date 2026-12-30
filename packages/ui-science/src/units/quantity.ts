import type { ValidityState } from "@bstudio/contracts";
import { formatNumber, type NumberFormat } from "@bstudio/ui";

export type QuantityFormat = { readonly text: string; readonly accessible: string };

/** A missing value is a gap, never a number. The unit "1" (dimensionless) is not written. */
export function formatQuantity(value: number | null, unit: string, precision?: number, format?: NumberFormat): QuantityFormat {
  if (value === null) return { text: "—", accessible: "not available" };
  const number = formatNumber(value, {
    ...(precision === undefined ? {} : { precision }),
    ...(format === undefined ? {} : { format }),
  });
  const text = unit === "" || unit === "1" ? number : `${number} ${unit}`;
  return { text, accessible: text };
}

const WORDS: Record<ValidityState, string> = {
  accepted: "Accepted",
  partial: "Partial",
  invalid: "Invalid",
  nonconverged: "Not converged",
  unavailable: "Not available",
};

/** A title with the validity word, so that an image or a table never looks accepted when it is not. */
export function titleWithValidity(title: string, validity: ValidityState): string {
  return validity === "accepted" ? title : `${title} (${WORDS[validity]})`;
}
