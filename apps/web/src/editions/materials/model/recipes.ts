// An analyze recipe runs on the parameters of the run it analyses.
import type { RecipeInput, RunConfig } from "@bstudio/contracts";
import { RESERVED_KEYS } from "@bstudio/domain-core/recipe";

export function analyzeInput(source: RunConfig, structureId: string, definition: Record<string, unknown>,
  inputs: RecipeInput["inputs"]): RecipeInput {
  const dropped: readonly string[] = [...RESERVED_KEYS, "sampler"];
  const kept = Object.fromEntries(Object.entries(source).filter(([key]) => !dropped.includes(key)));
  return { structureId, action: "analyze", seed: source.seed!, parameters: { ...kept, definition }, inputs };
}
