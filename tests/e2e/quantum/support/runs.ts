// Runs made through the API, for the specs that start from a finished result.
import type { RecipeInput } from "../../../../packages/contracts/src/api.ts";
import { api, newProject, settle, submit } from "../../../integration/helpers/api.ts";
import { DEFAULT_RAW, scfParameters, submitScf, type QcRaw } from "./helpers.ts";

export type Molecule = { atoms: { z: number; xyz_bohr: number[] }[]; charge?: number };
export type ScfRun = { projectId: string; structureId: string; attemptId: string };

export const H2: Molecule = { atoms: [{ z: 1, xyz_bohr: [0, 0, 0] }, { z: 1, xyz_bohr: [0, 0, 1.4] }] };

export async function molecule(m: Molecule): Promise<{ projectId: string; structureId: string }> {
  const projectId = (await newProject("quantum")).id;
  const structure = {
    schema: "structure.quantum/1" as const, charge: m.charge ?? 0, multiplicity: 1,
    atoms: m.atoms.map((a, i) => ({ id: i + 1, z: a.z, xyz_bohr: a.xyz_bohr as [number, number, number] })),
  };
  const reply = await api().createStructure(projectId, { source: "inline", structure, parentId: null });
  if (!reply.ok) throw new Error(reply.error.message);
  return { projectId, structureId: reply.value.id };
}

/** A finished SCF run; `state` is what it must end in. */
export async function scfRun(m: Molecule, over: Partial<QcRaw> = {}, state = "succeeded"): Promise<ScfRun> {
  const made = await molecule(m);
  const attemptId = await submitScf(made.structureId, made.projectId, over);
  const done = await settle(attemptId, 600_000);
  if (done.state !== state) throw new Error(`run ${attemptId} ended ${done.state}, not ${state}`);
  return { ...made, attemptId };
}

export function fieldInput(
  run: ScfRun,
  o: { quantity: "density" | "orbital"; orbital: number; grid: { origin: number[]; axes: number[][]; shape: number[] } },
  over: Partial<QcRaw> = {},
): RecipeInput {
  return {
    structureId: run.structureId, action: "field", seed: Number(DEFAULT_RAW.seed), inputs: [{ name: "scf", attemptId: run.attemptId }],
    parameters: {
      ...scfParameters({ ...DEFAULT_RAW, ...over }), quantity: o.quantity, orbital_index: o.quantity === "density" ? 0 : o.orbital - 1,
      grid: o.grid,
    },
  };
}

export async function fieldRun(run: ScfRun, o: Parameters<typeof fieldInput>[1]): Promise<string> {
  const job = await submit(run.projectId, fieldInput(run, o));
  const done = await settle(job.attempt.id, 120_000);
  if (done.state !== "succeeded") throw new Error(`field ${done.id} ended ${done.state}`);
  return done.id;
}
