import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { ScientificChart } from "./ScientificChart.tsx";

const steps = [0, 1, 2, 3, 4];
const table = {
  x: { id: "step", label: "step", unit: "1", values: steps },
  y: [
    { id: "e", label: "Energy", unit: "epsilon", values: [-4.2, -4.1, null, Number.NaN, -4.15] },
    { id: "t", label: "Temperature", unit: "1", values: [1, 1.1, 1.05, 0.98, 1.02] },
  ],
};

const meta = {
  title: "DS-O04/ScientificChart",
  component: ScientificChart,
  args: { title: "Run metrics", table, validity: "accepted", limitations: ["Illustrative values"], onDownloadCsv: () => {}, onDownloadPng: () => {} },
} satisfies Meta<typeof ScientificChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GapsAndNaN: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Download CSV" })).toBeVisible();
  },
};
export const Partial: Story = { args: { validity: "partial" } };
export const Empty: Story = { args: { table: { x: { ...table.x, values: [] }, y: [] } } };
