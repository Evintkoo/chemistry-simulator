import type { Meta, StoryObj } from "@storybook/react-vite";
import { energyView } from "../model/scfView.ts";
import { scfData } from "../testdata/scf.ts";
import { EnergyResults } from "./EnergyResults.tsx";

const meta = {
  title: "DS-DQ07/EnergyResults",
  component: EnergyResults,
  args: { validity: "accepted", ...energyView(scfData.list.manifest!.summary) },
} satisfies Meta<typeof EnergyResults>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Accepted: Story = {};
export const Nonconverged: Story = { args: { validity: "nonconverged", energies: [] } };
