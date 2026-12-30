import tokens from "../tokens.json" with { type: "json" };
import type { Theme } from "./themeCss.ts";

export function orbitalColors(theme: Theme): { positive: string; negative: string } {
  return { ...tokens.orbital[theme] };
}

// Okabe-Ito colors, distinct for color-blind readers, plus a gray.
const SPECIES = ["#0072B2", "#E69F00", "#009E73", "#CC79A7", "#56B4E9", "#D55E00", "#F0E442", "#8A8F99"] as const;

export function speciesColor(index: number): string {
  return SPECIES[Math.abs(Math.trunc(index)) % SPECIES.length] ?? SPECIES[0];
}

export function densityColor(theme: Theme): string {
  return theme === "light" ? "#6A4C93" : "#B79CE0";
}
