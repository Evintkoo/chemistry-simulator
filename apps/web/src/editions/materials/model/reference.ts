import type { CapabilitiesResponse, ReferencePanelProps } from "@bstudio/contracts";

/** The verification rows of this edition's gates; a row measured on another worker is not current. */
export function referenceEntries(
  refs: CapabilitiesResponse["references"],
  edition: string,
  digest: string,
): ReferencePanelProps["entries"] {
  const prefix = edition === "materials" ? "M-" : "Q-";
  return refs.filter((r) => r.gate.startsWith(prefix)).map((r) => ({ ...r, current: r.engineDigest === digest }));
}
