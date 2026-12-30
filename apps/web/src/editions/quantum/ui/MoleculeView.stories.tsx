import type { Meta, StoryObj } from "@storybook/react-vite";
import { MoleculeView } from "./MoleculeView.tsx";

const meta = { title: "DS-DQ08/MoleculeView", component: MoleculeView } satisfies Meta<typeof MoleculeView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
