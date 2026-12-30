import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatTile } from "./StatTile.tsx";

const meta = {
  title: "DS-M02/StatTile",
  component: StatTile,
  args: { label: "Temperature", value: 0.718, unit: "ε/kB" },
} satisfies Meta<typeof StatTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Missing: Story = { args: { value: null } };
