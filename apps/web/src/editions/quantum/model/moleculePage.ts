// What the molecule page loads and sends. No server call happens anywhere else for this page.
import type {
  ImportOptions, ImportPreview, ProjectDetail, ProjectDraft, QuantumStructure, StructureRevision,
} from "@bstudio/contracts";
import type { Api, ApiError } from "@bstudio/web-client";
import type { Result } from "@bstudio/domain-core";
import type { Flow } from "../../../app/flow.ts";

export type MoleculeData = {
  /** The newest revision, or null for a project without one. */
  latest: StructureRevision | null;
  /** Every revision, so that atom ids are never reused. */
  revisions: readonly StructureRevision[];
};

export function moleculeFlow(projectId: string): Flow<MoleculeData> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const values = replies.map((r) => (r as { ok: true; value: unknown }).value);
    if (values.length === 0) return { effect: { call: "getProject", args: [projectId] } };
    const project = values[0] as ProjectDetail;
    const summaries = [...project.structures].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const revisions = values.slice(1) as StructureRevision[];
    const next = summaries[revisions.length];
    if (next) return { effect: { call: "getStructure", args: [next.id] } };
    return { done: { latest: revisions.at(-1) ?? null, revisions } };
  };
}

type Section = { baseRevisionId: string | null; value: QuantumStructure };

/** The draft to open: the server's when it is based on the newest revision, else the revision and an offer. */
export function startingStructure(
  draft: ProjectDraft["structure"],
  latest: StructureRevision | null,
  empty: QuantumStructure,
): { value: QuantumStructure; offered: QuantumStructure | null } {
  const committed = (latest?.structure as QuantumStructure | undefined) ?? empty;
  const section = draft as Section | null;
  if (!section) return { value: committed, offered: null };
  return section.baseRevisionId === (latest?.id ?? null)
    ? { value: section.value, offered: null }
    : { value: committed, offered: section.value };
}

export type ImportChoice = { units: "angstrom" | "bohr"; charge: number; multiplicity: number };
export type Pending = { preview: ImportPreview; options: ImportOptions };

type Action = {
  run<T>(send: () => Promise<Result<T, ApiError>>, onOk?: (value: T) => void): Promise<void>;
};

export function moleculeIntents(d: {
  api: Api;
  projectId: string;
  action: Action;
  setPending(p: Pending | null): void;
  draft: { edit(section: "structure", value: null): void };
  /** A new version makes the page read the project again. */
  setVersion(update: (v: number) => number): void;
}) {
  // After a commit the draft section is cleared, so that it is not offered again.
  const committed = () => {
    d.draft.edit("structure", null);
    d.setVersion((v) => v + 1);
  };
  const logged = async <T>(reply: Promise<Result<T, ApiError>>) => {
    const r = await reply;
    if (!r.ok) d.api.log.debug("client_input_rejected", { code: r.error.code, route: "/quantum/projects/:pid/structure" });
    return r;
  };
  return {
    commit(structure: QuantumStructure, parentId: string | null) {
      return d.action.run(
        () => logged(d.api.createStructure(d.projectId, { source: "inline", structure, parentId })),
        committed,
      );
    },
    preview(file: Blob, choice: ImportChoice) {
      const options: ImportOptions = { format: "molecule_xyz", ...choice };
      return d.action.run(
        () => logged(d.api.importStructure(d.projectId, { file, options })),
        (preview) => d.setPending({ preview, options }),
      );
    },
    useImport(pending: Pending, parentId: string | null) {
      const { preview, options } = pending;
      return d.action.run(
        () => logged(d.api.createStructure(d.projectId, { source: "import", importId: preview.importId, options, parentId })),
        () => {
          d.setPending(null);
          committed();
        },
      );
    },
  };
}
