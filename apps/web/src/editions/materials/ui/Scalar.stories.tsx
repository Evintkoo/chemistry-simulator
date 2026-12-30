import type { Meta, StoryObj } from "@storybook/react-vite";
import { Scalar } from "./Scalar.tsx";

const meta = {
  title: "DS-DM06/Scalar",
  component: Scalar,
  args: { name: "potential_mean", label: "Potential energy", value: -1386.25, unit: "epsilon", status: "accepted" },
} satisfies Meta<typeof Scalar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Partial: Story = { args: { status: "partial" } };
export const Unavailable: Story = { args: { value: null, status: "unavailable" } };
