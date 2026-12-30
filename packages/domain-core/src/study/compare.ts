// Which runs may be put side by side, and where their recipes differ.
import type { AttemptState, RunConfig, Validity } from "@bstudio/contracts";
import { canonicalize, err, ok } from "../base/index.ts";
import type { DomainError, Json, Result } from "../base/index.ts";
import type { AnyConfig } from "../recipe/types.ts";

export type ComparableRun = { config: RunConfig | Json; validity: Validity | null; state?: AttemptState };
export type Difference = { path: string; values: unknown[] };

function refuse(code: "validation" | "scientific_validation", path: string, message: string): Result<never, DomainError> {
  return err({ code, message, issues: [{ path, code: "not_comparable", message }] });
}

const text = (value: unknown): string => {
  const got = canonicalize((value ?? null) as Json);
  return got.ok ? got.value : String(value);
};

/** One value per run; null where a run's recipe has no such field. */
function difference(path: string, values: unknown[]): Difference[] {
  return new Set(values.map(text)).size > 1 ? [{ path, values: values.map((v) => v ?? null) }] : [];
}

function fields(prefix: string, objects: readonly (object | undefined)[]): Difference[] {
  const keys = [...new Set(objects.flatMap((o) => Object.keys(o ?? {})))].sort();
  return keys.flatMap((key) => difference(`${prefix}/${key}`, objects.map((o) => (o as Record<string, unknown> | undefined)?.[key])));
}

export function checkComparable(items: ComparableRun[], allow: boolean): Result<Difference[], DomainError> {
  if (items.length < 2 || items.length > 16) return refuse("validation", "/attemptIds", "compare 2 to 16 runs");
  if (items.some((i) => i.validity !== "accepted")) {
    return refuse("scientific_validation", "/attemptIds", "only accepted runs can be compared");
  }
  const configs = items.map((i) => i.config as unknown as AnyConfig);
  if (new Set(configs.map((c) => c.edition)).size > 1) {
    return refuse("scientific_validation", "/attemptIds", "the runs belong to different editions");
  }
  if (new Set(configs.map((c) => c.units)).size > 1) {
    return refuse("scientific_validation", "/units", "the runs use different units");
  }
  // These change what is computed: refused unless the user asks for it.
  const model = [
    ...fields("/model", configs.map((c) => c.model)),
    ...difference("/basis/sha256", configs.map((c) => c.basis?.sha256)),
    ...difference("/method", configs.map((c) => c.method)),
  ];
  if (model.length > 0 && !allow) {
    return refuse("scientific_validation", model[0].path, `the runs differ in ${model.map((d) => d.path).join(", ")}`);
  }
  return ok([
    ...model,
    ...difference("/seed", configs.map((c) => c.seed)),
    ...difference("/initial_temperature", configs.map((c) => c.initial_temperature)),
    ...fields("/sampler", configs.map((c) => c.sampler)),
  ]);
}
