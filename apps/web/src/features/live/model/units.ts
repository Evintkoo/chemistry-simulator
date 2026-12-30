// The simulation's own units in plain words, shown once beside the numbers that use them.
const SHARED = "Reduced units: σ is about one atom's width and ε the strength of the pull between two atoms. " +
  "Temperature is that strength written as a temperature (ε/kB)";

/** Only molecular dynamics has a time, so only it explains τ. */
export function reducedUnits(action: string): string {
  return `${SHARED}${action === "md" ? ", and τ is roughly the time an atom takes to cross its own width" : ""}.`;
}
