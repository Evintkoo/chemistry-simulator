import type { Meta, StoryObj } from "@storybook/react-vite";
import { ThermoResultsPanel } from "./ThermoResultsPanel.tsx";
import { mc, md, summary } from "./testdata/thermo.ts";

const meta = {
  title: "DS-DM06/ThermoResultsPanel",
  component: ThermoResultsPanel,
  args: { table: md, summary, validity: "accepted", limitations: ["generic reduced LJ model"], onExportCsv: () => {}, onExportPng: () => {} },
} satisfies Meta<typeof ThermoResultsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MolecularDynamics: Story = {};
export const MonteCarlo: Story = { args: { table: mc } };
export const InsufficientSample: Story = { args: { summary: {} as never, validity: "partial" } };
