// RunConfig (program contract C1) from a structure and the request's parameters; its bytes and hash.
import type { BasisSet, CanonicalStructure, RecipeInput, RunConfig } from "@bstudio/contracts";
import { canonicalize, err, ok, sha256Hex } from "../base/index.ts";
import type { DomainError, Json, Result, Sha256Hex } from "../base/index.ts";
import type { ValidatedRecipe } from "./validate.ts";

/** Keys the server fills in; a request may not send them as parameters. */
export const RESERVED_KEYS = ["schema_version", "edition", "action", "units", "seed", "structure", "inputs"] as const;

export function buildConfig(
  s: CanonicalStructure,
  input: RecipeInput,
  basis: BasisSet | null,
  inputs: readonly { name: string; sha256: string }[],
): Record<string, unknown> {
  const quantum = s.schema === "structure.quantum/1";
  return {
    ...input.parameters,
    ...(basis === null ? {} : { basis }),
    ...(input.action === "analyze" ? { inputs: inputs.map(({ name, sha256 }) => ({ name, sha256 })) } : {}),
    schema_version: "1.0",
    edition: quantum ? "quantum" : "materials",
    action: input.action,
    units: quantum ? "atomic" : "lj_reduced",
    seed: input.seed,
    structure: s,
  };
}

export function composeRunConfig(v: ValidatedRecipe): Json {
  return v.config as unknown as Json;
}

export async function encodeRunConfig(config: Json | RunConfig): Promise<Result<{ bytes: Uint8Array; sha256: Sha256Hex }, DomainError>> {
  const text = canonicalize(config as Json);
  if (!text.ok) return err(text.error);
  const bytes = new TextEncoder().encode(text.value);
  return ok({ bytes, sha256: await sha256Hex(bytes) });
}
