import type { Meta, StoryObj } from "@storybook/react-vite";
import { LatticeParameters } from "./LatticeParameters.tsx";

const meta = {
  title: "DS-DM01/LatticeParameters",
  component: LatticeParameters,
  args: { value: { kind: "fcc", cells: ["4", "4", "4"], density: "0.8" }, issues: [], onChange: () => {}, onGenerate: () => {} },
} satisfies Meta<typeof LatticeParameters>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const BadDensity: Story = {
  args: {
    value: { kind: "fcc", cells: ["4", "4", "4"], density: "0" },
    issues: [{ path: "/density", code: "invalid_density", message: "density must be positive" }],
  },
};
export const BadCell: Story = {
  args: {
    value: { kind: "fcc", cells: ["21", "20", "20"], density: "0.8" },
    issues: [{ path: "/cells", code: "atom_count", message: "33600 atoms; at most 32768 are allowed" }],
  },
};
