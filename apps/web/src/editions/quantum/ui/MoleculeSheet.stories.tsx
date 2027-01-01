import type { Meta, StoryObj } from "@storybook/react-vite";
import { moleculeOf } from "../model/molecules.ts";
import { MoleculeSheet } from "./MoleculeSheet.tsx";

const meta = {
  title: "DS-DQ02/MoleculeSheet",
  component: MoleculeSheet,
  args: { open: true, start: moleculeOf("h2"), onEdit: () => {}, onUse: () => {}, onClose: () => {} },
} satisfies Meta<typeof MoleculeSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Editing: Story = {};
export const WithImport: Story = { args: { onImport: async () => "line 2 has no element" } };
