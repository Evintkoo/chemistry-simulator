import type { Meta, StoryObj } from "@storybook/react-vite";
import { ValidityBadge } from "./ValidityBadge.tsx";

const meta = {
  title: "DS-M02/ValidityBadge",
  component: ValidityBadge,
  args: { status: "accepted" },
} satisfies Meta<typeof ValidityBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Partial: Story = { args: { status: "partial" } };
export const Invalid: Story = { args: { status: "invalid" } };
export const NotConverged: Story = { args: { status: "nonconverged" } };
export const Unavailable: Story = { args: { status: "unavailable" } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
