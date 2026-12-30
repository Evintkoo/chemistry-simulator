import { initialSync } from "../../../features/drafts/model/draftSync.ts";
import { emptyMolecule } from "../model/moleculeForm.ts";
import { h2Structure } from "../model/starter.ts";
import type { MoleculeViewProps } from "../ui/MoleculeView.tsx";

const nothing = () => {};
const done = async () => {};

export const viewProps: MoleculeViewProps = {
  data: { state: "ready", value: { latest: null, revisions: [] } },
  draft: {
    state: {
      ...initialSync,
      server: { projectId: "p", rowVersion: 0, updatedAt: null, structure: null, recipe: null },
      structure: { baseRevisionId: null, value: h2Structure ?? emptyMolecule },
    },
    edit: nothing, flush: nothing, settled: async () => "saved" as const, useServer: nothing, keepMine: nothing,
  },
  action: { error: null, busy: false, run: done, reload: nothing },
  pending: null,
  intents: { commit: done, preview: done, useImport: done },
  setPending: nothing,
};
