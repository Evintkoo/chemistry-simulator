import type { Meta, StoryObj } from "@storybook/react-vite";
import { PeriodicCellEditor } from "./PeriodicCellEditor.tsx";
import { lattice } from "./testdata/lattice.ts";

const none = () => {};
const meta = {
  title: "DS-DM02/PeriodicCellEditor",
  component: PeriodicCellEditor,
  args: {
    structure: lattice(2), saveState: "saved", canUndo: false, canRedo: false, deleteBlocked: null,
    onChange: none, onInvalid: none, onDelete: none, onUndo: none, onRedo: none, onSave: none, onReload: none,
  },
} satisfies Meta<typeof PeriodicCellEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const KeyboardTable: Story = {};
export const Loading: Story = { args: { loading: true } };
export const Invalid: Story = { args: { structure: { ...lattice(1), cell: [-1, 2, 2] } } };
export const Conflict: Story = { args: { saveState: "conflict" } };
