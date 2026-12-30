import type { Meta, StoryObj } from "@storybook/react-vite";
import { MetricValue } from "./MetricValue.tsx";

const meta = {
  title: "DS-M02/MetricValue",
  component: MetricValue,
  args: { label: "Potential energy", value: -5.5, unit: "epsilon", status: "accepted" },
} satisfies Meta<typeof MetricValue>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Partial: Story = { args: { status: "partial" } };
export const NotConverged: Story = { args: { status: "nonconverged" } };
export const Unavailable: Story = { args: { value: null, status: "unavailable" } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
