// The designer's numbers and the request they make. The accept or refuse rules are domain-core's, as in the API.
import type { BasisSet, Issue, QuantumStructure, RecipeInput } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import { estimateConfig, MAX_SCREENING, validateRecipe } from "@bstudio/domain-core/recipe";
import type { QcRaw } from "./starter.ts";

const issue = (path: string, code: string, message: string): Issue => ({ path, code, message });

export function aoCount(shells: BasisSet["shells"], zs: readonly number[]): Result<number, readonly Issue[]> {
  let n = 0;
  for (const z of zs) {
    const own = shells.filter((s) => s.z === z);
    if (own.length === 0) return err([issue("/basis", "unsupported_model", `the basis has no shells for element ${z}`)]);
    for (const shell of own) n += shell.l === 0 ? 1 : 3;
  }
  return ok(n);
}

/** Bytes of the two-electron integrals the provider keeps. */
export function eriBytes(n: number, provider: QcRaw["provider"]): number {
  const pairs = (n * (n + 1)) / 2;
  if (provider === "direct") return 0;
  return provider === "dense" ? 8 * n ** 4 : (8 * pairs * (pairs + 1)) / 2;
}

const NUMBERS = [
  ["energyTol", "/scf/energy_tol_hartree"], ["rmsTol", "/scf/density_rms_tol"], ["residualTol", "/scf/residual_tol"],
  ["maxIterations", "/scf/max_iterations"], ["damping", "/scf/damping"], ["screening", "/integrals/screening_threshold"],
  ["overlapThreshold", "/algebra/overlap_eigenvalue_threshold"], ["memoryMib", "/execution/memory_budget_mib"], ["seed", "/seed"],
] as const;
type NumberKey = (typeof NUMBERS)[number][0];

export function toRecipeInput(
  raw: QcRaw,
  structureId: string,
  sets: readonly BasisSet[],
  zs: readonly number[],
): Result<RecipeInput, readonly Issue[]> {
  const issues: Issue[] = [];
  const value = {} as Record<NumberKey, number>;
  for (const [key, path] of NUMBERS) {
    value[key] = raw[key].trim() === "" ? NaN : Number(raw[key]);
    if (!Number.isFinite(value[key])) issues.push(issue(path, "non_finite", `${path.slice(1)} is not a finite number`));
  }
  if (value.screening < 0 || value.screening > MAX_SCREENING) {
    issues.push(issue("/integrals/screening_threshold", "invalid_value", `the screening threshold must be from 0 to ${MAX_SCREENING}`));
  }
  const set = sets.find((s) => s.name === raw.basis);
  if (!set) issues.push(issue("/basis", "unsupported_model", "unknown basis"));
  else {
    const count = aoCount(set.shells, zs);
    if (!count.ok) issues.push(...count.error);
  }
  if (issues.length > 0) return err(issues);
  return ok({
    structureId,
    action: "scf",
    seed: value.seed,
    inputs: [],
    parameters: {
      basis: { name: raw.basis },
      method: "rhf",
      scf: {
        guess: "core",
        energy_tol_hartree: value.energyTol,
        density_rms_tol: value.rmsTol,
        residual_tol: value.residualTol,
        max_iterations: value.maxIterations,
        damping: value.damping,
        diis: raw.diis,
      },
      integrals: { provider: raw.provider, screening_threshold: value.screening },
      algebra: { backend: "pure", overlap_eigenvalue_threshold: value.overlapThreshold },
      execution: { backend: "scalar", threads: 1, memory_budget_mib: value.memoryMib },
    },
  });
}

/** What the API would refuse, found by the same function it runs. */
export function recipeIssues(
  structure: QuantumStructure,
  input: RecipeInput,
  caps: { actions: string[]; basisSets: BasisSet[]; totalMib?: number },
): readonly Issue[] {
  const r = validateRecipe(structure, input, caps, []);
  if (r.ok) return [];
  // A refused recipe always says what it refuses.
  return r.error.issues!;
}

/** Memory the run would need with each integral provider, or null while the request is invalid. */
export function providerMemory(
  structure: QuantumStructure,
  input: RecipeInput,
  caps: { actions: string[]; basisSets: BasisSet[] },
): Record<QcRaw["provider"], number> | null {
  const checked = validateRecipe(structure, input, caps, []);
  if (!checked.ok) return null;
  const memory = (provider: QcRaw["provider"]) => {
    const config = checked.value.config as unknown as Parameters<typeof estimateConfig>[0];
    return estimateConfig({ ...config, integrals: { provider } }).memoryMib;
  };
  return { dense: memory("dense"), packed: memory("packed"), direct: memory("direct") };
}
