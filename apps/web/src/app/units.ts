// The engines write units in words; on screen they are the symbols Home and Project use.
const SYMBOLS: Record<string, string> = {
  epsilon: "ε", sigma: "σ", tau: "τ", "epsilon/k_B": "ε/kB", "epsilon/sigma": "ε/σ", "epsilon/sigma^3": "ε/σ³",
  "sigma^2": "σ²", "sigma^3": "σ³", "sigma^2/tau": "σ²/τ", "m*sigma/tau": "m·σ/τ", "bohr^-3": "per bohr³",
};

export const unitText = (unit: string): string => SYMBOLS[unit] ?? unit;
