import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatusChip } from "./StatusChip.tsx";

const meta = {
  title: "DS-M02/StatusChip",
  component: StatusChip,
  args: { state: "succeeded", validity: "accepted" },
} satisfies Meta<typeof StatusChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Running: Story = { args: { state: "running", validity: null } };
export const Stopped: Story = { args: { state: "cancelled", validity: null } };
export const Partial: Story = { args: { state: "cancelled", validity: "partial" } };
