// The submit rules R1-R4, M1-M14 and Q1-Q10: the server refuses everything the engines refuse.
import { validateContract } from "@bstudio/contracts";
import type { AttemptState, CanonicalStructure, EditionCapabilities, Issue, RecipeInput, RunConfig, Validity } from "@bstudio/contracts";
import { canonicalize, err, ok } from "../base/index.ts";
import type { DomainError, ErrorCode, Json, Result } from "../base/index.ts";
import { closePair, FAR_ATOM_MESSAGE, farAtom, MAX_MATERIALS_ATOMS, MAX_QUANTUM_ATOMS, MIN_NUCLEAR_DISTANCE, validateStructure } from "../structure/validate.ts";
import { buildConfig, RESERVED_KEYS } from "./compose.ts";
import { aoCount, estimateConfig } from "./estimate.ts";
import type { AnyConfig } from "./types.ts";

export const MAX_MEMORY_MIB = 4096;
export const MAX_OUTPUT_BYTES = 2 * 1024 ** 3;
export const MAX_AO = 64;
export const MAX_GRID = 128;
/** A larger threshold drops integrals that change the energy visibly. */
export const MAX_SCREENING = 1e-8;
/** The engine stores the step of a frame as a u32. */
export const MAX_STEPS = 4294967295;
/** The engine reads no more extra electrons than this. */
const MIN_CHARGE = -128;

/**
 * An earlier run used as input. Pass only `succeeded` and `accepted` attempts; a named input without
 * one is refused. `state` and `validity`, when given, are checked too.
 */
export type InputRun = { name: string; config: RunConfig | Json; sha256: string; state?: AttemptState; validity?: Validity | null };
/** `totalMib` is the most memory the engine can give one run. */
export type EditionCaps = Pick<EditionCapabilities, "actions" | "basisSets"> & { totalMib?: number };
export type ValidatedRecipe = { structureId: string; config: RunConfig };

class Refused extends Error {
  constructor(readonly code: ErrorCode, readonly path: string, readonly reason: string, message: string) {
    super(message);
  }
}

function refuse(code: ErrorCode, reason: string, path: string, message: string): never {
  throw new Refused(code, path, reason, message);
}
function science(path: string, message: string, reason = "invalid_value"): never {
  refuse("scientific_validation", reason, path, message);
}
function unsupported(path: string, message: string, reason = "unsupported"): never {
  refuse("unsupported", reason, path, message);
}
function overBudget(message: string, path = "/execution/memory_budget_mib"): never {
  science(path, message, "budget_exceeded");
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const same = (a: unknown, b: unknown): boolean => {
  const x = canonicalize(a as Json);
  const y = canonicalize(b as Json);
  return x.ok && y.ok && x.value === y.value;
};

function requiredInputs(input: RecipeInput): string[] {
  if (input.action === "field") return ["scf"];
  if (input.action !== "analyze") return [];
  const kind = record(input.parameters.definition).kind;
  return kind === "vacancy_formation" ? ["pristine", "vacancy"] : ["run"];
}

/** R4: the set of names, then a usable run of the right action behind each name. */
function resolveInputs(input: RecipeInput, runs: readonly InputRun[]): Map<string, { name: string; sha256: string; config: AnyConfig }> {
  const wanted = requiredInputs(input);
  const given = input.inputs.map((i) => i.name).sort();
  if (given.join(",") !== [...wanted].sort().join(",")) {
    refuse("validation", "input_names", "/inputs", `this action takes the inputs: ${wanted.join(", ") || "none"}`);
  }
  const found = new Map<string, { name: string; sha256: string; config: AnyConfig }>();
  for (const { name } of input.inputs) {
    const run = runs.find((r) => r.name === name);
    const config = run?.config as unknown as AnyConfig | undefined;
    const allowed = name === "run" ? ["md", "mc"] : name === "scf" ? ["scf"] : ["relax"];
    if (run === undefined || config === undefined || !allowed.includes(config.action) ||
      (run.state !== undefined && run.state !== "succeeded") || (run.validity !== undefined && run.validity !== "accepted")) {
      science("/inputs", `input ${name} must be a succeeded, accepted ${allowed.join(" or ")} run`, "input_not_accepted");
    }
    found.set(name, { name, sha256: run.sha256, config });
  }
  return found;
}

function nonFinite(value: unknown, path: string): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) refuse("validation", "non_finite", path, `${path} is not a finite number`);
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) nonFinite(item, `${path}/${key}`);
  }
}

/** Limits the schema also states, checked first so that they keep their own code and path. */
function outOfRange(config: Record<string, unknown>): void {
  const inside = (value: unknown, min: number, max: number, path: string) => {
    if (typeof value === "number" && (value < min || value > max)) science(path, `${path} must be from ${min} to ${max}`);
  };
  const definition = record(config.definition);
  // The engines read these as u64; a number past the exact integers does not arrive as one.
  const sampling = record(config.sampling);
  for (const key of ["warmup_steps", "thermo_stride", "trajectory_stride"]) {
    inside(sampling[key], -Infinity, Number.MAX_SAFE_INTEGER, `/sampling/${key}`);
  }
  inside(definition.bins, 1, 10000, "/definition/bins");
  inside(definition.max_lag_frames, 1, Infinity, "/definition/max_lag_frames");
  if (typeof definition.r_max === "number" && definition.r_max <= 0) science("/definition/r_max", "r_max must be positive");
  const sampler = record(config.sampler);
  inside(sampler.moves, 1, Infinity, "/sampler/moves");
  inside(sampler.max_steps, 1, Number.MAX_SAFE_INTEGER, "/sampler/max_steps");
  inside(record(config.scf).max_iterations, 1, 1000, "/scf/max_iterations");
  inside(record(config.integrals).screening_threshold, 0, MAX_SCREENING, "/integrals/screening_threshold");
  const shape = record(config.grid).shape;
  if (Array.isArray(shape)) for (const n of shape) inside(n, 1, MAX_GRID, "/grid/shape");
}

type Inputs = ReturnType<typeof resolveInputs>;

function materialsRules(config: AnyConfig, structure: CanonicalStructure, inputs: Inputs): void {
  const issues: Issue[] = validateStructure(structure);
  if (issues.length > 0) science("/structure", issues[0].message, issues[0].code); // M1
  const s = structure as unknown as { cell: number[]; atoms: { ids: number[]; positions: number[][] } };
  const atoms = s.atoms.ids.length;
  const model = config.model!;
  const neighbors = config.neighbors!;
  const sampling = config.sampling!;
  const sampler = config.sampler;
  const skin = neighbors.kind === "verlet" ? neighbors.skin! : 0;
  const halfBox = Math.min(...s.cell) / 2;

  for (const key of ["sigma", "epsilon", "cutoff"] as const) {
    if (!(model[key] > 0)) science("/model", `${key} must be positive`); // M3
  }
  if (skin < 0) science("/neighbors/skin", "skin must not be negative");
  if (closePair(s.atoms.positions, 0.5 * model.sigma, s.cell) !== null) {
    science("/structure", "two atoms are closer than 0.5 sigma", "overlapping_atoms"); // M2
  }
  if (model.cutoff + skin > halfBox) science("/model/cutoff", "cutoff + skin exceeds half the shortest box side"); // M4
  if ((config.action === "md" || config.action === "mc") && !(config.initial_temperature! > 0)) {
    science("/initial_temperature", "initial_temperature must be positive"); // M6
  }
  if (config.action === "md" && !(sampler!.dt! > 0)) science("/sampler/dt", "dt must be positive"); // M7
  if (config.action === "mc") {
    if (!(sampler!.temperature! > 0)) science("/sampler/temperature", "temperature must be positive");
    if (!(sampler!.initial_step! > 0)) science("/sampler/initial_step", "initial_step must be positive");
  }
  if (config.action === "relax") {
    if (!(sampler!.force_tol! > 0)) science("/sampler/force_tol", "force_tol must be positive");
    if (sampler!.energy_tol! < 0) science("/sampler/energy_tol", "energy_tol must not be negative");
  }
  if (sampling.thermo_stride === 0) science("/sampling/thermo_stride", "a stride of 0 records nothing"); // M8
  if (sampling.trajectory_stride === 0) science("/sampling/trajectory_stride", "a stride of 0 records nothing");
  if (config.action === "md" || config.action === "mc") {
    const key = config.action === "md" ? "steps" : "moves";
    const length = sampler![key]!;
    if (length === 0) science(`/sampler/${key}`, `${key} must be at least 1`);
    if (length > MAX_STEPS) overBudget(`at most ${MAX_STEPS} ${key}`, `/sampler/${key}`);
    if (sampling.warmup_steps > length) science("/sampling/warmup_steps", "warmup is longer than the run");
  }
  if (config.remove_com && atoms < 2) science("/remove_com", "removing the center of mass motion needs 2 atoms"); // M9
  if (config.action === "analyze") analyzeRules(config, s, inputs);
}

function analyzeRules(config: AnyConfig, s: { cell: number[]; atoms: { ids: number[] } }, inputs: Inputs): void {
  const definition = config.definition!;
  if (definition.kind === "vacancy_formation") {
    const pristine = inputs.get("pristine")!.config;
    const vacancy = inputs.get("vacancy")!.config;
    const all = (pristine.structure.atoms as { ids: number[] }).ids;
    const left = (vacancy.structure.atoms as { ids: number[] }).ids;
    const known = new Set(all);
    if (!same(pristine.model, config.model) || !same(vacancy.model, config.model) ||
      !same(pristine.structure.cell, vacancy.structure.cell) || !left.every((id) => known.has(id)) || left.length !== all.length - 1) {
      science("/inputs", "vacancy must be the pristine run minus one atom, with the same model and cell"); // M14
    }
    return;
  }
  const atoms = s.atoms.ids.length;
  if (definition.kind === "rdf") { // M10; bins and r_max > 0 are already checked
    if (definition.r_max! > Math.min(...s.cell) / 2) science("/definition/r_max", "r_max exceeds half the box");
    if (atoms < 2) science("/definition/kind", "rdf needs at least 2 atoms");
  }
  const run = inputs.get("run")!.config;
  if (definition.kind === "msd" && run.action === "mc") {
    unsupported("/definition/kind", "Monte Carlo moves have no time, so there is no msd", "unsupported_model"); // M12
  }
  if (!same(run.structure.cell, s.cell) || (run.structure.atoms as { ids: number[] }).ids.length !== atoms) {
    science("/structure", "cell or atom count differ from the input run"); // M13
  }
  if (!same(run.model, config.model)) science("/model", "the model differs from the input run");
  if (definition.kind === "msd") {
    const { trajectory_stride: stride, warmup_steps: warmup } = run.sampling!;
    const frames = Math.floor(run.sampler!.steps! / stride) - Math.floor(warmup / stride);
    if (definition.max_lag_frames! > frames - 1) science("/definition/max_lag_frames", `the input run has ${frames} frames`); // M11
  }
}

type Atom = { id: number; z: number; xyz_bohr: number[] };
type Molecule = { atoms: Atom[]; charge: number; multiplicity: number };

/** Q1 and the element range of Q2; they need no parameters. */
function moleculeRules(s: Molecule): void {
  const atoms = s.atoms;
  if (atoms.length === 0 || atoms.length > MAX_QUANTUM_ATOMS || new Set(atoms.map((a) => a.id)).size !== atoms.length ||
    !atoms.every((a) => Number.isSafeInteger(a.id) && a.id > 0)) {
    science("/structure/atoms", `1 to ${MAX_QUANTUM_ATOMS} atoms with unique ids are needed`);
  }
  atoms.forEach((a, i) => {
    if (a.z < 1 || a.z > 10) unsupported(`/structure/atoms/${i}/z`, "only H to Ne are supported");
  });
  const far = farAtom(atoms.map((a) => a.xyz_bohr));
  if (far !== -1) science(`/structure/atoms/${far}`, FAR_ATOM_MESSAGE, "coordinate_range");
}

function quantumRules(config: AnyConfig, inputs: Inputs): void {
  const s = config.structure as unknown as Molecule;
  if (s.multiplicity !== 1) science("/structure/multiplicity", "only closed shells (multiplicity 1) are supported"); // Q3
  const electrons = s.atoms.reduce((sum, a) => sum + a.z, 0) - s.charge;
  if (electrons <= 0 || electrons % 2 !== 0) science("/structure/charge", `${electrons} electrons: an even positive number is needed`); // Q4
  if (s.charge < MIN_CHARGE) science("/structure/charge", `the charge must be at least ${MIN_CHARGE}`);
  if (closePair(s.atoms.map((a) => a.xyz_bohr), MIN_NUCLEAR_DISTANCE, null) !== null) {
    science("/structure", "two nuclei are closer than 0.1 bohr", "overlapping_atoms"); // Q5
  }
  const n = aoCount(s.atoms, config.basis!.shells);
  if (n > MAX_AO) overBudget(`${n} basis functions; at most ${MAX_AO}`, "/basis"); // Q6
  if (electrons / 2 > n) science("/structure/charge", `${electrons} electrons do not fit in ${n} orbitals`);
  for (const key of ["energy_tol_hartree", "density_rms_tol", "residual_tol"] as const) {
    if (!(config.scf![key] > 0)) science(`/scf/${key}`, `${key} must be positive`);
  }
  if (!(config.algebra!.overlap_eigenvalue_threshold > 0)) {
    science("/algebra/overlap_eigenvalue_threshold", "overlap_eigenvalue_threshold must be positive");
  }
  if (config.scf!.damping < 0 || config.scf!.damping >= 1) science("/scf/damping", "damping must be in [0, 1)"); // Q7
  if (config.action !== "field") return;
  const [a, b, c] = config.grid!.axes;
  const volume = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  if (!Number.isFinite(volume) || volume === 0) science("/grid/axes", "the grid axes are coplanar or too long"); // Q8
  if (config.orbital_index! < 0 || config.orbital_index! >= n) science("/orbital_index", `orbital_index must be 0 to ${n - 1}`); // Q9
  const scf = inputs.get("scf")!.config;
  const molecule = (m: Molecule) => [m.charge, m.atoms.map((atom) => [atom.z, atom.xyz_bohr])];
  if (!same(molecule(s), molecule(scf.structure as unknown as Molecule)) || config.basis!.sha256 !== scf.basis!.sha256) {
    science("/inputs", "nuclei, charge or basis differ from the scf run"); // Q10
  }
}

function check(s: CanonicalStructure, input: RecipeInput, caps: EditionCaps, runs: readonly InputRun[]): ValidatedRecipe {
  if (!caps.actions.includes(input.action)) unsupported("/action", `the engine cannot run ${input.action}`); // R3
  for (const key of RESERVED_KEYS) {
    if (Object.hasOwn(input.parameters, key)) refuse("validation", "reserved_key", `/parameters/${key}`, `${key} is not a parameter`);
  }
  const inputs = resolveInputs(input, runs);
  const quantum = s.schema === "structure.quantum/1";
  // A vacancy formation energy is about the pristine run's structure, whatever revision was sent.
  const structure = record(input.parameters.definition).kind === "vacancy_formation" && inputs.has("pristine")
    ? (inputs.get("pristine")!.config.structure as unknown as CanonicalStructure)
    : s;

  let basis = null;
  if (quantum) {
    moleculeRules(structure as unknown as Molecule);
    if (input.parameters.method !== "rhf") unsupported("/method", "only rhf is supported");
    const asked = record(input.parameters.basis);
    if (asked.shells !== undefined) unsupported("/basis", "shells come from the server's catalog; give the name only");
    basis = caps.basisSets.find((b) => b.name === asked.name) ?? unsupported("/basis", "unknown basis");
    if (Object.keys(asked).length !== 1) refuse("validation", "additionalProperties", "/basis", "give the basis name only");
  } else {
    if ((structure as unknown as { atoms: { ids: unknown[] } }).atoms.ids.length > MAX_MATERIALS_ATOMS) {
      overBudget(`more than ${MAX_MATERIALS_ATOMS} atoms`);
    }
    const kind = record(input.parameters.neighbors).kind;
    if (input.action === "mc" && typeof kind === "string" && kind !== "direct") {
      unsupported("/neighbors/kind", "Monte Carlo uses direct pairs"); // M5
    }
  }

  const composed = buildConfig(structure, input, basis, [...inputs.values()]);
  nonFinite(composed, "");
  outOfRange(composed);
  const contract = validateContract("config", composed);
  if (!contract.ok) {
    const first = contract.issues[0];
    throw new ContractRefused(contract.issues, `${first.path || "/"} ${first.message}`);
  }
  const config = composed as unknown as AnyConfig;
  if (quantum) quantumRules(config, inputs);
  else materialsRules(config, structure, inputs);

  const budget = config.execution.memory_budget_mib; // R2
  const limit = Math.min(MAX_MEMORY_MIB, caps.totalMib ?? MAX_MEMORY_MIB);
  if (budget > limit) overBudget(`the budget of ${budget} MiB is above ${limit} MiB`);
  const estimate = estimateConfig(config);
  if (estimate.memoryMib > budget) overBudget(`the run needs ${estimate.memoryMib} MiB, the budget is ${budget} MiB`);
  if (estimate.outputBytes > MAX_OUTPUT_BYTES) overBudget("the run would write more than 2 GiB");
  return { structureId: input.structureId, config: composed as unknown as RunConfig };
}

class ContractRefused extends Error {
  constructor(readonly issues: readonly Issue[], message: string) {
    super(message);
  }
}

export function validateRecipe(
  s: CanonicalStructure,
  input: RecipeInput,
  caps: EditionCaps,
  runs: InputRun[],
): Result<ValidatedRecipe, DomainError> {
  try {
    return ok(check(s, input, caps, runs));
  } catch (error) {
    if (error instanceof ContractRefused) return err({ code: "validation", message: error.message, issues: error.issues });
    if (!(error instanceof Refused)) throw error;
    const { code, path, reason, message } = error;
    return err({ code, message, issues: [{ path, code: reason, message }] });
  }
}
