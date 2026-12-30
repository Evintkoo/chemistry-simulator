// One small run of every action, for the suites of plans 06 to 09 and for `stack.py seed`.
import type { MaterialsStructure, QuantumStructure, RecipeInput } from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";
import { api, newProject, settle, submit, unwrap } from "./api.ts";

export type Examples = {
  materials: { projectId: string; md: string; mc: string; relax: string; rdf: string; msd: string; vacancy: string; cancelledMd: string };
  quantum: { projectId: string; h2: string; h2o: string; densityField: string; orbitalField: string; nonconverged: string };
};

const SEED = 123456;
const SETTLE_MS = 120_000;
/** Also fits the shipped engine, so plan 09 can run the same set. */
const EXECUTION = { backend: "scalar", threads: 1, memory_budget_mib: 1024 };

/** The model, neighbours and sampling shared by every materials example. */
export const materialsParameters = (): Record<string, unknown> => ({
  model: { kind: "lj_12_6", sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.3 },
  initial_temperature: 1.2,
  remove_com: true,
  sampling: { warmup_steps: 200, thermo_stride: 10, trajectory_stride: 100 },
  execution: EXECUTION,
});

export const mdParameters = (steps: number): Record<string, unknown> => ({
  ...materialsParameters(),
  sampler: { kind: "nve", dt: 0.002, steps },
});

/** FCC, `cells` unit cells on each side, at the density of the LJ triple point region. */
export function fcc(cells: number): MaterialsStructure {
  const built = buildLattice({ kind: "fcc", cells: [cells, cells, cells], density: 0.8442 });
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}

const atom = (id: number, z: number, x: number, y: number, zz: number) => ({ id, z, xyz_bohr: [x, y, zz] });
const molecule = (atoms: ReturnType<typeof atom>[]): QuantumStructure =>
  ({ schema: "structure.quantum/1", atoms, charge: 0, multiplicity: 1 }) as QuantumStructure;
export const h2 = (): QuantumStructure => molecule([atom(1, 1, 0, 0, 0), atom(2, 1, 0, 0, 1.4)]);
export const h2o = (): QuantumStructure =>
  molecule([atom(1, 8, 0, 0, 0.2217), atom(2, 1, 0, 1.4309, -0.8867), atom(3, 1, 0, -1.4309, -0.8867)]);

export const scfParameters = (maxIterations = 100): Record<string, unknown> => ({
  basis: { name: "sto-3g" },
  method: "rhf",
  scf: { guess: "core", energy_tol_hartree: 1e-10, density_rms_tol: 1e-8, residual_tol: 1e-8, max_iterations: maxIterations, damping: 0, diis: true },
  integrals: { provider: "dense", screening_threshold: 0 },
  algebra: { backend: "pure", overlap_eigenvalue_threshold: 1e-8 },
  execution: EXECUTION,
});

/** A cubic grid of `points` per side reaching `half` bohr each way from the origin. */
export function fieldParameters(quantity: "density" | "orbital", orbital: number, points: number, half: number): Record<string, unknown> {
  const step = (2 * half) / (points - 1);
  return {
    ...scfParameters(),
    quantity,
    orbital_index: orbital,
    grid: { origin: [-half, -half, -half], axes: [[step, 0, 0], [0, step, 0], [0, 0, step]], shape: [points, points, points] },
  };
}

async function addStructure(projectId: string, structure: MaterialsStructure | QuantumStructure, parentId: string | null = null): Promise<string> {
  return (await unwrap(api().createStructure(projectId, { source: "inline", structure, parentId }))).id;
}

async function finished(projectId: string, input: RecipeInput, state = "succeeded"): Promise<string> {
  const { attempt } = await submit(projectId, input);
  const last = await settle(attempt.id, SETTLE_MS);
  if (last.state !== state) throw new Error(`${input.action} ended ${last.state} (${last.errorCode}), wanted ${state}`);
  return attempt.id;
}

/** Cancels a long md run once it has reported progress. */
async function cancelled(projectId: string, structureId: string): Promise<string> {
  const { attempt } = await submit(projectId, { structureId, action: "md", seed: SEED + 1, parameters: mdParameters(200_000), inputs: [] });
  const client = api();
  const deadline = Date.now() + SETTLE_MS;
  while ((await unwrap(client.getAttempt(attempt.id))).progress === null) {
    if (Date.now() > deadline) throw new Error("the long md run reported no progress");
    await new Promise((done) => setTimeout(done, 100));
  }
  await unwrap(client.cancelAttempt(attempt.id));
  const last = await settle(attempt.id, SETTLE_MS);
  if (last.state !== "cancelled") throw new Error(`the cancelled md run ended ${last.state}`);
  return attempt.id;
}

async function materials(): Promise<Examples["materials"]> {
  const { id: projectId } = await newProject("materials", "Example: Lennard-Jones solid");
  const lattice = fcc(4);
  const latticeId = await addStructure(projectId, lattice);
  const run = (structureId: string, action: RecipeInput["action"], parameters: Record<string, unknown>, inputs: RecipeInput["inputs"] = []) =>
    finished(projectId, { structureId, action, seed: SEED, parameters, inputs });

  const md = await run(latticeId, "md", mdParameters(2000));
  const mc = await run(latticeId, "mc", {
    ...materialsParameters(),
    neighbors: { kind: "direct" },
    sampler: { kind: "mc_nvt", temperature: 1.2, moves: 500, initial_step: 0.1, tune_moves: true },
  });

  // Atom 1 is pushed off its site, so relaxation has something to do.
  const moved = structuredClone(lattice);
  moved.atoms.positions[0][0] += 0.1;
  const movedId = await addStructure(projectId, moved, latticeId);
  const vacant = structuredClone(moved);
  for (const column of [vacant.atoms.ids, vacant.atoms.species_index, vacant.atoms.positions, vacant.atoms.images]) column.pop();
  vacant.provenance = { ...vacant.provenance, kind: "defect" } as MaterialsStructure["provenance"];
  const vacantId = await addStructure(projectId, vacant, movedId);
  const relaxParameters = {
    ...materialsParameters(),
    sampling: { warmup_steps: 0, thermo_stride: 10, trajectory_stride: 100 },
    sampler: { kind: "relax", force_tol: 1e-4, energy_tol: 1e-8, max_steps: 2000 },
  };
  const relax = await run(movedId, "relax", relaxParameters);
  const vacancyRelax = await run(vacantId, "relax", relaxParameters);

  const analyze = (definition: Record<string, unknown>) => ({ ...materialsParameters(), definition });
  const rdf = await run(latticeId, "analyze", analyze({ kind: "rdf", bins: 100, r_max: 3 }), [{ name: "run", attemptId: md }]);
  const msd = await run(latticeId, "analyze", analyze({ kind: "msd", max_lag_frames: 5 }), [{ name: "run", attemptId: md }]);
  const vacancy = await run(movedId, "analyze", analyze({ kind: "vacancy_formation" }), [
    { name: "pristine", attemptId: relax },
    { name: "vacancy", attemptId: vacancyRelax },
  ]);
  const cancelledMd = await cancelled(projectId, latticeId);
  return { projectId, md, mc, relax, rdf, msd, vacancy, cancelledMd };
}

async function quantum(): Promise<Examples["quantum"]> {
  const { id: projectId } = await newProject("quantum", "Example: hydrogen and water");
  const h2Id = await addStructure(projectId, h2());
  const h2oId = await addStructure(projectId, h2o());
  const scf = (structureId: string): RecipeInput => ({ structureId, action: "scf", seed: SEED, parameters: scfParameters(), inputs: [] });
  const field = (structureId: string, from: string, parameters: Record<string, unknown>): RecipeInput =>
    ({ structureId, action: "field", seed: SEED, parameters, inputs: [{ name: "scf", attemptId: from }] });

  const h2Run = await finished(projectId, scf(h2Id));
  const h2oRun = await finished(projectId, scf(h2oId));
  const densityField = await finished(projectId, field(h2Id, h2Run, fieldParameters("density", 0, 32, 6)));
  // Orbital 4 is the highest occupied one of water (10 electrons).
  const orbitalField = await finished(projectId, field(h2oId, h2oRun, fieldParameters("orbital", 4, 32, 6)));
  const nonconverged = await finished(projectId, { ...scf(h2oId), parameters: scfParameters(1) }, "nonconverged");
  return { projectId, h2: h2Run, h2o: h2oRun, densityField, orbitalField, nonconverged };
}

export async function seedExamples(): Promise<Examples> {
  return { materials: await materials(), quantum: await quantum() };
}
