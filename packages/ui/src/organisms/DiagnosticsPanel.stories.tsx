import type { Meta, StoryObj } from "@storybook/react-vite";
import { DiagnosticsPanel } from "./DiagnosticsPanel.tsx";

const meta = {
  title: "DS-O03/DiagnosticsPanel",
  component: DiagnosticsPanel,
  args: { warnings: [{ code: "energy_drift", message: "Energy drift exceeds the threshold" }], errorCode: null, limitations: ["The potential is truncated, not shifted"] },
} satisfies Meta<typeof DiagnosticsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Failed: Story = { args: { errorCode: "nonconverged" } };
