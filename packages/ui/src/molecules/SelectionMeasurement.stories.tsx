import type { Meta, StoryObj } from "@storybook/react-vite";
import { SelectionMeasurement } from "./SelectionMeasurement.tsx";

const meta = {
  title: "DS-M03/SelectionMeasurement",
  component: SelectionMeasurement,
  args: { selectedIds: [0, 1], distance: { value: 1.4, unit: "bohr" } },
} satisfies Meta<typeof SelectionMeasurement>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Empty: Story = { args: { selectedIds: [], distance: null } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
