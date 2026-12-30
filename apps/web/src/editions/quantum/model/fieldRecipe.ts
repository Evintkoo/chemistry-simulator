// What a field job asks for: the grid (decision Q5) and the recipe built from the finished SCF run.
import type { Issue, RecipeInput } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import type { Grid } from "@bstudio/ui-science";
import type { Vec3 } from "./elements.ts";

export type FieldQuantity = "density" | "orbital";
export type GridRaw = { origin: [string, string, string]; spacing: string; points: [string, string, string] };

const PADDING = 6;
export const MAX_POINTS = 128;

/** Pads the nuclei box by 6 bohr; the spacing grows until no axis has more than 128 points. */
export function defaultGrid(nuclei: readonly Vec3[], spacing: number): Grid {
  const low = [0, 1, 2].map((d) => Math.min(...nuclei.map((p) => p[d]!)) - PADDING);
  const high = [0, 1, 2].map((d) => Math.max(...nuclei.map((p) => p[d]!)) + PADDING);
  const count = (d: number, h: number) => {
    let n = Math.ceil((high[d]! - low[d]!) / h) + 1;
    while (low[d]! + (n - 1) * h < high[d]!) n += 1;
    return n;
  };
  let h = spacing;
  while ([0, 1, 2].some((d) => count(d, h) > MAX_POINTS)) h *= 1.05;
  return {
    origin: [low[0]!, low[1]!, low[2]!],
    axes: [[h, 0, 0], [0, h, 0], [0, 0, h]],
    shape: [count(0, h), count(1, h), count(2, h)],
  };
}

export function gridToRaw(g: Grid): GridRaw {
  return { origin: g.origin.map(String) as GridRaw["origin"], spacing: String(g.axes[0][0]), points: g.shape.map(String) as GridRaw["points"] };
}

export function gridFromRaw(raw: GridRaw): Result<Grid, readonly Issue[]> {
  const issues: Issue[] = [];
  const number = (text: string) => (text.trim() === "" ? NaN : Number(text));
  const origin = raw.origin.map(number) as [number, number, number];
  const h = number(raw.spacing);
  const shape = raw.points.map(number) as [number, number, number];
  if (!origin.every(Number.isFinite)) issues.push({ path: "/grid/origin", code: "non_finite", message: "The origin needs three finite numbers" });
  if (!(Number.isFinite(h) && h > 0)) issues.push({ path: "/grid/axes", code: "invalid_value", message: "The spacing must be positive" });
  if (!shape.every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_POINTS)) {
    issues.push({ path: "/grid/shape", code: "invalid_value", message: `Each axis takes 1 to ${MAX_POINTS} points` });
  }
  if (issues.length > 0) return err(issues);
  return ok({ origin, axes: [[h, 0, 0], [0, h, 0], [0, 0, h]], shape });
}

// Filled in by the server, so a recipe never sends them.
const RESERVED = ["schema_version", "edition", "action", "units", "seed", "structure", "inputs"];

/** `orbital` is the 1-based number on screen. The basis goes by name only (D20). */
export function fieldRecipeInput(
  scfConfig: Record<string, unknown>,
  structureId: string,
  scfAttemptId: string,
  o: { quantity: FieldQuantity; orbital: number; grid: Grid },
): RecipeInput {
  const parameters = Object.fromEntries(Object.entries(scfConfig).filter(([key]) => !RESERVED.includes(key)));
  return {
    structureId,
    action: "field",
    seed: scfConfig.seed as number,
    inputs: [{ name: "scf", attemptId: scfAttemptId }],
    parameters: {
      ...parameters,
      basis: { name: (scfConfig.basis as { name: string }).name },
      quantity: o.quantity,
      orbital_index: o.quantity === "density" ? 0 : o.orbital - 1,
      grid: o.grid,
    },
  };
}
