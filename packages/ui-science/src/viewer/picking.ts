import type { Atom } from "@bstudio/contracts";

/** The stable atom id behind a drawn instance. */
export function pickId(instanceId: number, shown: Uint32Array, atoms: readonly Atom[]): number | null {
  const source = shown[instanceId];
  return source === undefined ? null : (atoms[source]?.id ?? null);
}
