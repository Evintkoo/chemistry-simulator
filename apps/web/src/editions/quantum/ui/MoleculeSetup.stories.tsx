import type { Meta, StoryObj } from "@storybook/react-vite";
import { molSetupFromConfig } from "../model/molSetup.ts";
import { moleculeOf } from "../model/molecules.ts";
import { MoleculeSetup } from "./MoleculeSetup.tsx";

const meta = {
  title: "DS-DQ03/MoleculeSetup",
  component: MoleculeSetup,
  args: {
    setup: molSetupFromConfig({ structure: moleculeOf("h2"), basis: { name: "sto-3g" } }), was: {}, problems: [], primary: "again",
    secondary: null, busy: false, blocked: null, preview: null, running: false,
    onChange: () => {}, onUndo: () => {}, onAct: () => {}, onEditMolecule: () => {},
  },
} satisfies Meta<typeof MoleculeSetup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Hydrogen: Story = {};
export const Changed: Story = {
  args: { was: { basis: "Quick" }, primary: "changes", secondary: "keep", preview: { shown: true, onToggle: () => {} } },
};
export const Blocked: Story = { args: { blocked: "Server not reachable", problems: ["The molecule has no electrons."] } };
