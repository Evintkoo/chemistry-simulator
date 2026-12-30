import type { Meta, StoryObj } from "@storybook/react-vite";
import { ProvenancePanel } from "./ProvenancePanel.tsx";

const meta = {
  title: "DS-O05/ProvenancePanel",
  component: ProvenancePanel,
  args: { entries: [{ label: "Seed", value: "42", copyable: true }], artifacts: [{ name: "thermo.bsar", bytes: 128, sha256: "9f86d081884c7d65", href: "#a" }] },
} satisfies Meta<typeof ProvenancePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
