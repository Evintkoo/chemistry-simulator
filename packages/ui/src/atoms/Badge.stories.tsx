import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./Badge.tsx";

const meta = {
  title: "DS-A02/Badge",
  component: Badge,
  args: { tone: "success", text: "Accepted" },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Warning: Story = { args: { tone: "warning", text: "Partial" } };
export const Danger: Story = { args: { tone: "danger", text: "Invalid" } };
export const Info: Story = { args: { tone: "info", text: "Running" } };
export const Neutral: Story = { args: { tone: "neutral", text: "Queued" } };
