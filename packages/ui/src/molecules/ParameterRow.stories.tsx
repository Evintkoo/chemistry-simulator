import type { Meta, StoryObj } from "@storybook/react-vite";
import { ParameterRow } from "./ParameterRow.tsx";

const meta = {
  title: "DS-M01/ParameterRow",
  component: ParameterRow,
  args: { label: "Ensemble", children: "NVE" },
} satisfies Meta<typeof ParameterRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
