import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChartLegend } from "./ChartLegend.tsx";

const meta = {
  title: "DS-M03/ChartLegend",
  component: ChartLegend,
  args: { items: [{ id: "e", label: "Potential", color: "#0072B2", visible: true }, { id: "k", label: "Kinetic", color: "#D55E00", visible: false }], onToggle: () => {} },
} satisfies Meta<typeof ChartLegend>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
