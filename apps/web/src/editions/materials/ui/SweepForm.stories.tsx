import type { Meta, StoryObj } from "@storybook/react-vite";
import { SweepForm } from "./SweepForm.tsx";

const meta = {
  title: "DS-DM07/SweepForm",
  component: SweepForm,
  args: {
    value: { temperatures: "1.0, 1.5", densities: "0.8", seeds: "1, 2" }, errors: {}, blocked: null, busy: false,
    rows: [{ temperature: 1, density: 0.8, seed: 1, edge: [6.84, 6.84, 6.84], issue: null, estimate: { memoryMib: 21, outputBytes: 9000000, wallLimitS: 3600, aoCount: null } }],
    onChange: () => {}, onSubmit: () => {},
  },
} satisfies Meta<typeof SweepForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Quota: Story = { args: { rows: [], blocked: "A study has at most 64 points, not 65" } };
