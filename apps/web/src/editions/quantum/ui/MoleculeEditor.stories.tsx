import type { Meta, StoryObj } from "@storybook/react-vite";
import { editorProps } from "../testdata/molecule.ts";
import { MoleculeEditor } from "./MoleculeEditor.tsx";

const meta = { title: "DS-DQ02/MoleculeEditor", component: MoleculeEditor, args: editorProps } satisfies Meta<typeof MoleculeEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { saveState: "saving", busy: true } };
export const Invalid: Story = {
  args: { issues: [{ path: "/atoms", code: "overlapping_atoms", message: "nuclei 1 and 2 are closer than 0.1 bohr" }] },
};
export const Conflict: Story = { args: { saveState: "conflict" } };
/** Selection, measurement and edits all work from the table with the keyboard. */
export const KeyboardTable: Story = { args: { selectedIds: [1, 2] } };
