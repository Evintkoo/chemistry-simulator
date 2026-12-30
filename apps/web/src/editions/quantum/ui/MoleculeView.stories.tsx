import type { Meta, StoryObj } from "@storybook/react-vite";
import { viewProps } from "../testdata/moleculeView.ts";
import { MoleculeView } from "./MoleculeView.tsx";

const meta = { title: "DS-DQ08/MoleculeView", component: MoleculeView, args: viewProps } satisfies Meta<typeof MoleculeView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
export const Loading: Story = { args: { data: { state: "loading" } } };
