import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { atom, scene } from "../viewer/testdata/atoms.ts";
import { StructureEditor } from "./StructureEditor.tsx";

const meta = {
  title: "DS-O01/StructureEditor",
  component: StructureEditor,
  args: {
    label: "Structure", scene: scene([atom(1)]), selectedIds: [], onSelect: () => {},
    rows: [{ id: 1, species: "Ar", raw: ["0", "0", "0"] }], unit: "sigma", readOnly: false, errors: {}, onEdit: () => {},
    saveState: "saved", canUndo: false, canRedo: false, onUndo: () => {}, onRedo: () => {}, onSave: () => {}, onReload: () => {},
  },
} satisfies Meta<typeof StructureEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Saved: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("toolbar", { name: "Structure editing" })).toBeVisible();
  },
};
export const Conflict: Story = { args: { saveState: "conflict", canUndo: true } };
