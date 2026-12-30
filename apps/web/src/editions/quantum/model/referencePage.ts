import type { CapabilitiesResponse } from "@bstudio/contracts";
import { referenceEntries } from "./reference.ts";

export function referenceList(caps: CapabilitiesResponse): ReturnType<typeof referenceEntries> {
  const digest = caps.editions.find((e) => e.edition === "quantum")?.workerDigest ?? "";
  return referenceEntries(caps.references, digest);
}

export function referenceState(caps: CapabilitiesResponse | undefined): ReturnType<typeof referenceEntries> | null {
  return caps ? referenceList(caps) : null;
}
