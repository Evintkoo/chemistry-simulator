// The structure lab's rules: the lattice wizard, the vacancy tool and the two ways a revision is stored.
import type { CreateStructureRequest, Issue, MaterialsStructure, ProjectDraft, StructureRevision } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import { buildLattice } from "@bstudio/domain-core/structure";
import type { Flow } from "../../../app/flow.ts";

export type LatticeRaw = { kind: "sc"|"bcc"|"fcc"; cells: [string,string,string]; density: string };

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
/** NaN for anything that is not a plain decimal number. */
export const toNumber = (raw: string): number => (NUMBER.test(raw.trim()) ? Number(raw.trim()) : Number.NaN);

export function parseLattice(r: LatticeRaw): Result<Parameters<typeof buildLattice>[0], readonly Issue[]> {
  const spec = { kind: r.kind, cells: r.cells.map(toNumber) as [number, number, number], density: toNumber(r.density) };
  // The builder owns the rules, so the form and the wizard cannot differ.
  const built = buildLattice(spec);
  return built.ok ? ok(spec) : err(built.error.issues ?? []);
}

export function removeAtom(s: MaterialsStructure, id: number, parentSha256: string): MaterialsStructure {
  const gone = s.atoms.ids.indexOf(id);
  if (gone < 0) throw new Error(`there is no atom ${id}`);
  const keep = <T>(list: readonly T[]) => list.filter((_, i) => i !== gone);
  return {
    ...s,
    atoms: {
      ids: keep<number>(s.atoms.ids),
      species_index: keep<number>(s.atoms.species_index),
      positions: keep<[number, number, number]>(s.atoms.positions),
      images: keep<[number, number, number]>(s.atoms.images),
    },
    provenance: { kind: "vacancy", params: { removed_id: id }, parent_sha256: parentSha256 },
  } as MaterialsStructure;
}

// A stored revision ends the draft of the structure; the recipe section of the draft stays.
function revisionFlow(projectId: string, body: CreateStructureRequest): Flow<string> {
  return (replies) => {
    const [created, read, cleared] = replies;
    if (!created) return { effect: { call: "createStructure", args: [projectId, body] } };
    if (!created.ok) return { error: created.error };
    if (!read) return { effect: { call: "getDraft", args: [projectId] } };
    if (!read.ok) return { error: read.error };
    const draft = read.value as ProjectDraft;
    if (!cleared) {
      return { effect: { call: "putDraft", args: [projectId, { structure: null, recipe: draft.recipe }, { ifMatch: draft.rowVersion }] } };
    }
    if (!cleared.ok) return { error: cleared.error };
    return { done: (created.value as StructureRevision).id };
  };
}

export function commitFlow(projectId: string, s: MaterialsStructure, parentId: string | null): Flow<string> {
  return revisionFlow(projectId, { source: "inline", structure: s, parentId });
}

export function importFlow(projectId: string, importId: string, options: Extract<CreateStructureRequest, { source: "import" }>["options"],
  parentId: string | null): Flow<string> {
  return revisionFlow(projectId, { source: "import", importId, options, parentId });
}
