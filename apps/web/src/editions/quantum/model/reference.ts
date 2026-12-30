// The reference rows this edition shows.
import type { ReferenceRow } from "@bstudio/contracts";

/** Quantum gates only; a row measured on another worker binary is not current. */
export function referenceEntries(rows: readonly ReferenceRow[], workerDigest: string): (ReferenceRow & { current: boolean })[] {
  return rows.filter((r) => r.gate.startsWith("Q-")).map((r) => ({ ...r, current: r.engineDigest === workerDigest }));
}
