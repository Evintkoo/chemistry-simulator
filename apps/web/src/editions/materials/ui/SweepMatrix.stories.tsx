import type { Meta, StoryObj } from "@storybook/react-vite";
import { SweepMatrix } from "./SweepMatrix.tsx";

const cell = (temperature: number, values: { used: number; mean: number | null; ci95: [number, number] | null }) => ({
  temperature, density: 0.8, used: values.used, excluded: [], stat: { n: values.used, mean: values.mean, ci95: values.ci95 },
});
const meta = {
  title: "DS-DM07/SweepMatrix",
  component: SweepMatrix,
  args: {
    quantity: "potential_mean", quantities: ["potential_mean"], links: [], onQuantity: () => {},
    cells: [cell(1, { used: 2, mean: -5.1, ci95: [-5.3, -4.9] }), cell(1.5, { used: 1, mean: -4.7, ci95: null })],
  },
} satisfies Meta<typeof SweepMatrix>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Running: Story = {
  args: { cells: [{ ...cell(1, { used: 0, mean: null, ci95: null }), excluded: [{ state: "running", index: 0 }] }] },
};
export const Failures: Story = {
  args: { cells: [{ ...cell(1, { used: 1, mean: -5, ci95: null }), excluded: [{ state: "interrupted", index: 1 }, { state: "failed", index: 2 }] }] },
};
