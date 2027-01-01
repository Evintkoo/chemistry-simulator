// The examples of the start page: each makes a project, a structure and a recipe, and runs it while you watch.
import type {
  CanonicalStructure, Edition, JobResponse, ProjectDetail, QuantumStructure, RecipeInput, RecipeRevision, StructureRevision,
} from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";
import type { StageData } from "@bstudio/ui-science";
import type { Flow } from "../../../app/flow.ts";

export type Example = {
  readonly id: string;
  readonly edition: Edition;
  readonly title: string;
  /** What a simulation made from it is called. */
  readonly name: string;
  /** What you will see, in plain words. */
  readonly summary: string;
  /** Size and method, shown small. */
  readonly facts: string;
  /** The edition starter this card replaces. */
  readonly starterId?: string;
  /** Below the default speed of the action, for an example whose first moments are the point. */
  readonly stepsPerSecond?: number;
  structure(): CanonicalStructure;
  recipe(structureId: string): RecipeInput;
  /** The recipe section of a project draft, so that the designer opens with this example's values. */
  draft(structureId: string): { baseRevisionId: string | null; value: Record<string, unknown> };
};

type Lj = {
  density: number;
  temperature: number;
  sampler: Record<string, unknown>;
  action: "md" | "mc";
  stride: { warmup: number; thermo: number; trajectory: number };
};

function lattice(density: number): CanonicalStructure {
  const built = buildLattice({ kind: "fcc", cells: [4, 4, 4], density });
  // Four cells of a positive density are always a lattice.
  return (built as Extract<typeof built, { ok: true }>).value;
}

function lennardJones(o: Lj): Pick<Example, "structure" | "recipe" | "draft"> {
  const mc = o.action === "mc";
  return {
    // The designer's form holds every number as text.
    draft: (structureId) => ({
      baseRevisionId: structureId,
      value: {
        ensemble: mc ? "mc" : "nve", sigma: "1", epsilon: "1", cutoff: "2.5", skin: "0.3", cutoffMode: "force_shift",
        neighbors: mc ? "direct" : "verlet", temperature: String(o.temperature), seed: "1", dt: "0.002",
        steps: String(o.sampler.steps ?? 10000), moves: String(o.sampler.moves ?? 200000), initialStep: "0.1",
        forceTol: "1e-6", energyTol: "1e-10", maxSteps: "5000", memoryMib: "1024", removeCom: !mc, tuneMoves: true,
        warmup: String(o.stride.warmup), thermoStride: String(o.stride.thermo), trajectoryStride: String(o.stride.trajectory),
      },
    }),
    structure: () => lattice(o.density),
    recipe: (structureId) => ({
      structureId,
      action: o.action,
      seed: 1,
      inputs: [],
      parameters: {
        model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
        neighbors: mc ? { kind: "direct" } : { kind: "verlet", skin: 0.3 },
        initial_temperature: o.temperature,
        remove_com: !mc,
        sampler: o.sampler,
        sampling: { warmup_steps: o.stride.warmup, thermo_stride: o.stride.thermo, trajectory_stride: o.stride.trajectory },
        execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
      },
    }),
  };
}

/** Nuclei as [atomic number, x, y, z] in bohr. */
function molecule(nuclei: readonly (readonly [number, number, number, number])[]): Pick<Example, "structure" | "recipe" | "draft"> {
  const structure: QuantumStructure = {
    schema: "structure.quantum/1",
    atoms: nuclei.map(([z, x, y, zz], i) => ({ id: i + 1, z, xyz_bohr: [x, y, zz] })),
    charge: 0,
    multiplicity: 1,
  };
  return {
    draft: (structureId) => ({
      baseRevisionId: null,
      value: {
        structureId, basis: "sto-3g", energyTol: "1e-10", rmsTol: "1e-8", residualTol: "1e-8", maxIterations: "100", damping: "0",
        screening: "0", overlapThreshold: "1e-8", seed: "1", diis: false, provider: "dense",
      },
    }),
    structure: () => structure,
    recipe: (structureId) => ({
      structureId,
      action: "scf",
      seed: 1,
      inputs: [],
      parameters: {
        basis: { name: "sto-3g" },
        method: "rhf",
        scf: { guess: "core", energy_tol_hartree: 1e-10, density_rms_tol: 1e-8, residual_tol: 1e-8, max_iterations: 100, damping: 0, diis: false },
        integrals: { provider: "dense", screening_threshold: 0 },
        algebra: { backend: "pure", overlap_eigenvalue_threshold: 1e-8 },
        execution: { backend: "scalar", threads: 1, memory_budget_mib: 1024 },
      },
    }),
  };
}

export const EXAMPLES: readonly Example[] = [
  {
    id: "lj-liquid",
    name: "Crystal melting",
    starterId: "lj-256",
    stepsPerSecond: 150,
    edition: "materials",
    title: "Crystal melting into a liquid",
    summary: "256 atoms start on a perfect lattice and shake loose.",
    facts: "Lennard-Jones, molecular dynamics, 256 atoms",
    ...lennardJones({
      density: 0.8, temperature: 1.4, action: "md", sampler: { kind: "nve", dt: 0.002, steps: 20000 },
      stride: { warmup: 2000, thermo: 10, trajectory: 100 },
    }),
  },
  {
    id: "lj-gas",
    name: "Hot gas",
    edition: "materials",
    title: "Hot gas of atoms",
    summary: "A thin, fast gas: watch atoms fly, collide and scatter.",
    facts: "Lennard-Jones, molecular dynamics, 256 atoms",
    ...lennardJones({
      density: 0.2, temperature: 2.5, action: "md", sampler: { kind: "nve", dt: 0.002, steps: 20000 },
      stride: { warmup: 2000, thermo: 10, trajectory: 100 },
    }),
  },
  {
    id: "lj-mc",
    name: "Monte Carlo liquid",
    edition: "materials",
    title: "Liquid sampled by Monte Carlo",
    summary: "Random moves, accepted or rejected, settle into a liquid.",
    facts: "Lennard-Jones, Monte Carlo, 256 atoms",
    ...lennardJones({
      density: 0.6, temperature: 1.2, action: "mc",
      sampler: { kind: "mc_nvt", temperature: 1.2, moves: 204800, initial_step: 0.1, tune_moves: true },
      stride: { warmup: 51200, thermo: 256, trajectory: 2560 },
    }),
  },
  {
    id: "water",
    name: "Water",
    edition: "quantum",
    title: "Electrons of a water molecule",
    summary: "The electron cloud reshapes until the energy stops falling.",
    facts: "Hartree-Fock, STO-3G basis, 10 electrons",
    ...molecule([[8, 0, 0, 0.2217], [1, 0, 1.4309, -0.8867], [1, 0, -1.4309, -0.8867]]),
  },
  {
    id: "methane",
    name: "Methane",
    edition: "quantum",
    title: "Electrons of methane",
    summary: "A carbon atom shares its electrons with four hydrogens.",
    facts: "Hartree-Fock, STO-3G basis, 10 electrons",
    ...molecule([
      [6, 0, 0, 0], [1, 1.1854, 1.1854, 1.1854], [1, -1.1854, -1.1854, 1.1854], [1, -1.1854, 1.1854, -1.1854],
      [1, 1.1854, -1.1854, -1.1854],
    ]),
  },
  {
    id: "h2",
    name: "Hydrogen molecule",
    edition: "quantum",
    title: "The hydrogen molecule",
    summary: "Two electrons hold two protons together: the simplest covalent bond.",
    starterId: "h2",
    facts: "Hartree-Fock, STO-3G basis, 2 electrons",
    ...molecule([[1, 0, 0, -0.6992], [1, 0, 0, 0.6992]]),
  },
];

/** The still picture of a card until its recorded frame has loaded: the structure the run starts with. */
export const previewData = (example: Example): StageData => structureData(example.structure());

/** A structure as the stage draws it. */
export function structureData(s: CanonicalStructure | QuantumStructure): StageData {
  if (s.schema === "structure.quantum/1") {
    return { kind: "molecule", unit: "bohr", atoms: s.atoms.map((a) => ({ z: a.z, position: a.xyz_bohr })) };
  }
  const [x, y, z] = s.cell;
  return {
    kind: "structure",
    unit: "sigma",
    cell: [[x, 0, 0], [0, y, 0], [0, 0, z]],
    atoms: s.atoms.positions.map((position, i) => ({ id: s.atoms.ids[i]!, position, species: "Atom", colorIndex: 0, radius: 0.42 })),
  };
}

function create(example: Example, name: string, replies: Parameters<Flow<unknown>>[0]) {
  const [project, structure] = replies.map((r) => (r.ok ? r.value : undefined));
  if (!project) return { call: "createProject" as const, args: [{ name, edition: example.edition }] };
  const pid = (project as ProjectDetail).id;
  if (!structure) {
    return { call: "createStructure" as const, args: [pid, { source: "inline", structure: example.structure(), parentId: null }] };
  }
  return null;
}

const failure = (replies: Parameters<Flow<unknown>>[0]) => {
  const failed = replies.find((r) => !r.ok);
  return failed && !failed.ok ? { error: failed.error } : null;
};

/** Create the project, its structure and its recipe, submit it live, and give the run page. */
export function runLiveFlow(example: Example, name: string, idempotencyKey: string): Flow<{ to: string }> {
  return (replies) => {
    // The fifth call sets the speed; the run exists by then, so its refusal stops nothing.
    const failed = failure(replies.slice(0, 4));
    if (failed) return failed;
    const call = create(example, name, replies);
    if (call) return { effect: call };
    const [project, structure, recipe, job] = replies.map((r) => (r.ok ? r.value : undefined));
    const pid = (project as ProjectDetail).id;
    if (!recipe) return { effect: { call: "createRecipe", args: [pid, example.recipe((structure as StructureRevision).id)] } };
    if (!job) {
      const body = { recipeId: (recipe as RecipeRevision).id, live: true };
      return { effect: { call: "submitJob", args: [pid, body, { idempotencyKey }] } };
    }
    const { id } = (job as JobResponse).attempt;
    if (example.stepsPerSecond !== undefined && replies.length === 4) {
      return { effect: { call: "setLiveControl", args: [id, { paused: false, stepsPerSecond: example.stepsPerSecond }] } };
    }
    return { done: { to: `/${example.edition}/runs/${id}` } };
  };
}

/** Create the project, its structure and a draft of the settings, and give the designer. */
export function setUpFlow(example: Example, name: string): Flow<{ to: string }> {
  return (replies) => {
    const failed = failure(replies);
    if (failed) return failed;
    const call = create(example, name, replies);
    if (call) return { effect: call };
    // A refused reply ended the flow above.
    const [project, structure, draft] = replies.map((r) => (r as Extract<typeof r, { ok: true }>).value);
    const pid = (project as ProjectDetail).id;
    if (!draft) {
      const recipe = example.draft((structure as StructureRevision).id);
      // 0: the project has no draft yet.
      return { effect: { call: "putDraft", args: [pid, { structure: null, recipe }, { ifMatch: 0 }] } };
    }
    return { done: { to: `/${example.edition}/projects/${pid}/experiments/new` } };
  };
}
