import type { Meta, StoryObj } from "@storybook/react-vite";
import { energyViewProps, run } from "../testdata/scf.ts";
import { EnergyRunView } from "./EnergyRunView.tsx";

const meta = { title: "DS-DQ08/EnergyRunView", component: EnergyRunView, args: energyViewProps } satisfies Meta<typeof EnergyRunView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Converged: Story = {};
export const Nonconverged: Story = { args: { run: { ...run, state: "nonconverged", validity: "partial" } } };
