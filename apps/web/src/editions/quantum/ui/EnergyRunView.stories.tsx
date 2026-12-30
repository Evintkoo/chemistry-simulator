import type { Meta, StoryObj } from "@storybook/react-vite";
import { EnergyRunView } from "./EnergyRunView.tsx";

const meta = { title: "DS-DQ08/EnergyRunView", component: EnergyRunView } satisfies Meta<typeof EnergyRunView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
