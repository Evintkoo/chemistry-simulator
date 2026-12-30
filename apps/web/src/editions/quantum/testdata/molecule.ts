import { h2Structure } from "../model/starter.ts";
import type { MoleculeEditorProps } from "../ui/MoleculeEditor.tsx";

const nothing = () => {};

export const editorProps: MoleculeEditorProps = {
  structure: h2Structure, unit: "bohr", rawEdits: {}, cellErrors: {}, selectedIds: [], issues: [],
  chargeSpin: { charge: "0", multiplicity: "1", electrons: 2, issues: [], onChange: nothing },
  saveState: "saved", canUndo: false, canRedo: false, busy: false, addZ: 1,
  onAddZ: nothing, onUnit: nothing, onSelect: nothing, onEdit: nothing, onUndo: nothing, onRedo: nothing, onAdd: nothing,
  onDelete: nothing, onSave: nothing, onUseServer: nothing, onKeepMine: nothing, onCommit: nothing,
};
