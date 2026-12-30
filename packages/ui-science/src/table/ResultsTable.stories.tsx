import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { ResultsTable } from "./ResultsTable.tsx";

const column = (values: Float64Array | (number | null)[]) => ({
  x: { id: "step", label: "step", unit: "1", values: Array.from({ length: values.length }, (_, i) => i) },
  y: [{ id: "e", label: "Energy", unit: "epsilon", values }],
});

const meta = {
  title: "DS-O04/ResultsTable",
  component: ResultsTable,
  args: { caption: "Energy per step", table: column([-4.2, null, Number.NaN]), validity: "accepted", onDownloadCsv: () => {} },
} satisfies Meta<typeof ResultsTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const GapsAndNaN: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("table")).toHaveAttribute("aria-rowcount", "4");
  },
};
export const ManyRows: Story = { args: { table: column(new Float64Array(100_000)) } };
export const Partial: Story = { args: { validity: "partial" } };
export const Empty: Story = { args: { table: column([]) } };
