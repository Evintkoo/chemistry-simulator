// The points of a study: each is a structure and a recipe that passed the submit rules.
import type { CanonicalStructure, MaterialsStructure, QuantumStructure, StudyRequest } from "@bstudio/contracts";
import { canonicalize, err, ok } from "../base/index.ts";
import type { DomainError, Json, Result } from "../base/index.ts";
import { RESERVED_KEYS } from "../recipe/compose.ts";
import type { AnyConfig } from "../recipe/types.ts";
import { validateRecipe } from "../recipe/validate.ts";
import type { ValidatedRecipe } from "../recipe/validate.ts";

export const MAX_STUDY_POINTS = 64;

export type StudyPoint = { label: Record<string, number>; structure: CanonicalStructure; recipe: ValidatedRecipe };

type Draft = { label: Record<string, number>; structure: CanonicalStructure; config: AnyConfig };

class Refused extends Error {
  constructor(readonly error: DomainError) {
    super(error.message);
  }
}

function invalid(path: string, message: string): never {
  throw new Refused({ code: "validation", message, issues: [{ path, code: "invalid_study", message }] });
}

function checkCount(count: number): void {
  if (count < 1 || count > MAX_STUDY_POINTS) invalid("/", `a study has 1 to ${MAX_STUDY_POINTS} points, not ${count}`);
}

function rescale(s: MaterialsStructure, density: number, parentSha256: string | null): MaterialsStructure {
  if (!(density > 0 && Number.isFinite(density))) invalid("/densities", "densities must be positive");
  const current = s.atoms.ids.length / (s.cell[0] * s.cell[1] * s.cell[2]);
  const factor = Math.cbrt(current / density);
  const scale = (v: readonly number[]) => v.map((x) => x * factor) as [number, number, number];
  return {
    ...s,
    cell: scale(s.cell),
    atoms: { ...s.atoms, positions: s.atoms.positions.map(scale) },
    provenance: { kind: "rescale", params: { density }, parent_sha256: parentSha256 },
  } as MaterialsStructure;
}

function sweep(config: AnyConfig, s: CanonicalStructure, req: Extract<StudyRequest, { kind: "sweep" }>, parent: string | null): Draft[] {
  if (s.schema !== "structure.materials/1" || !["md", "mc", "relax"].includes(config.action)) {
    invalid("/kind", "a sweep needs a materials md, mc or relax recipe");
  }
  checkCount(req.temperatures.length * req.densities.length * req.seeds.length);
  const drafts: Draft[] = [];
  for (const temperature of req.temperatures) {
    for (const density of req.densities) {
      const structure = rescale(s as MaterialsStructure, density, parent);
      for (const seed of req.seeds) {
        drafts.push({
          label: { temperature, density, seed },
          structure,
          config: {
            ...config,
            seed,
            initial_temperature: temperature,
            ...(config.action === "mc" ? { sampler: { ...config.sampler!, temperature } } : {}),
          },
        });
      }
    }
  }
  return drafts;
}

function bondScan(config: AnyConfig, s: CanonicalStructure, distances: readonly number[]): Draft[] {
  const molecule = s as QuantumStructure;
  if (s.schema !== "structure.quantum/1" || config.action !== "scf" || molecule.atoms.length !== 2 ||
    !molecule.atoms.every((a) => a.z === 1)) {
    invalid("/kind", "a bond scan needs an scf recipe of two hydrogen atoms");
  }
  checkCount(distances.length);
  return distances.map((distance) => {
    if (!(distance > 0 && Number.isFinite(distance))) invalid("/distancesBohr", "distances must be positive");
    const structure = {
      ...molecule,
      atoms: molecule.atoms.map((a, i) => ({ ...a, xyz_bohr: [0, 0, i === 0 ? 0 : distance] })),
    } as QuantumStructure;
    return { label: { distanceBohr: distance }, structure, config };
  });
}

function vacancy(config: AnyConfig, s: CanonicalStructure, atomId: number, parent: string | null): Draft[] {
  if (s.schema !== "structure.materials/1" || config.action !== "relax") invalid("/kind", "a vacancy study needs a relax recipe");
  const solid = s as MaterialsStructure;
  const gone = solid.atoms.ids.indexOf(atomId);
  if (gone < 0) invalid("/atomId", `there is no atom ${atomId}`);
  const keep = <T>(list: readonly T[]) => list.filter((_, i) => i !== gone);
  const structure = {
    ...solid,
    atoms: {
      ids: keep<number>(solid.atoms.ids),
      species_index: keep<number>(solid.atoms.species_index),
      positions: keep<[number, number, number]>(solid.atoms.positions),
      images: keep<[number, number, number]>(solid.atoms.images),
    },
    provenance: { kind: "vacancy", params: { removed_id: atomId }, parent_sha256: parent },
  } as MaterialsStructure;
  return [{ label: { vacancy: 0 }, structure: s, config }, { label: { vacancy: 1 }, structure, config }];
}

/** The point goes through the same rules as a single submit. */
function validated(draft: Draft, structureId: string, index: number): StudyPoint {
  const { config, structure } = draft;
  const reserved: readonly string[] = RESERVED_KEYS;
  const parameters: Record<string, unknown> = Object.fromEntries(Object.entries(config).filter(([key]) => !reserved.includes(key)));
  const basis = config.basis;
  if (basis !== undefined) parameters.basis = { name: basis.name };
  const got = validateRecipe(
    structure,
    { structureId, action: config.action as "md", seed: config.seed, parameters, inputs: [] },
    { actions: [config.action], basisSets: basis === undefined ? [] : [basis as never] },
    [],
  );
  if (!got.ok) {
    const issues = got.error.issues?.map((i) => ({ ...i, path: `/points/${index}${i.path}` }));
    throw new Refused({ ...got.error, message: `point ${index}: ${got.error.message}`, ...(issues ? { issues } : {}) });
  }
  return { label: draft.label, structure, recipe: got.value };
}

/** `parentSha256` is the digest of the base structure revision, recorded in the provenance of changed structures. */
export function planStudy(
  base: ValidatedRecipe,
  s: CanonicalStructure,
  req: StudyRequest,
  parentSha256: string | null = null,
): Result<StudyPoint[], DomainError> {
  try {
    const config = base.config as unknown as AnyConfig;
    const drafts = req.kind === "sweep"
      ? sweep(config, s, req, parentSha256)
      : req.kind === "bond_scan"
        ? bondScan(config, s, req.distancesBohr)
        : vacancy(config, s, req.atomId, parentSha256);
    const points = drafts.map((draft, i) => validated(draft, base.structureId, i));
    const seen = new Set<string>();
    for (const point of points) {
      const text = canonicalize(point.recipe.config as unknown as Json);
      if (!text.ok) return err(text.error);
      if (seen.has(text.value)) invalid("/", "two points of the study are identical");
      seen.add(text.value);
    }
    return ok(points);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return err(error.error);
  }
}
