// The H2 starter (decision Q2): a project, its structure and a recipe draft the user submits.
import type { ProjectDetail, QuantumStructure, StructureRevision } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";
import { EXAMPLES, projectName } from "../../../features/projects/model/examples.ts";
import { BOHR_IN_ANGSTROM } from "./elements.ts";

const hydrogen = EXAMPLES.find((e) => e.starterId === "h2")!;

/** The designer's form: every number as the user typed it. */
export type QcRaw = {
  basis: string; energyTol: string; rmsTol: string; residualTol: string; maxIterations: string; damping: string; screening: string;
  overlapThreshold: string; memoryMib: string; seed: string; diis: boolean; provider: "dense" | "packed" | "direct";
};
/** The recipe section of a project draft. Without `memoryMib` the designer takes the worker's default. */
export type QcDraft = Omit<QcRaw, "memoryMib"> & { memoryMib?: string; structureId: string };

export const starterH2: Omit<QcRaw, "memoryMib"> = {
  basis: "sto-3g", energyTol: "1e-10", rmsTol: "1e-8", residualTol: "1e-8", maxIterations: "100", damping: "0", screening: "0",
  overlapThreshold: "1e-8", seed: "1", diis: false, provider: "dense",
};

export const h2Structure: QuantumStructure = {
  schema: "structure.quantum/1",
  atoms: [
    { id: 1, z: 1, xyz_bohr: [0, 0, -0.37 / BOHR_IN_ANGSTROM] },
    { id: 2, z: 1, xyz_bohr: [0, 0, 0.37 / BOHR_IN_ANGSTROM] },
  ],
  charge: 0,
  multiplicity: 1,
};

export const starterFlow: Flow<{ to: string }> = (replies) => {
  const failed = replies.find((r) => !r.ok);
  if (failed && !failed.ok) return { error: failed.error };
  const [project, structure, draft] = replies.map((r) => (r.ok ? r.value : null));
  if (project === undefined) {
    return { effect: { call: "createProject", args: [{ name: projectName(hydrogen, new Date()), edition: "quantum" }] } };
  }
  const pid = (project as ProjectDetail).id;
  if (structure === undefined) {
    return { effect: { call: "createStructure", args: [pid, { source: "inline", structure: h2Structure, parentId: null }] } };
  }
  if (draft === undefined) {
    const value: QcDraft = { ...starterH2, structureId: (structure as StructureRevision).id };
    return { effect: { call: "putDraft", args: [pid, { structure: null, recipe: { baseRevisionId: null, value } }, { ifMatch: 0 }] } };
  }
  return { done: { to: `/quantum/projects/${pid}/experiments/new` } };
};
