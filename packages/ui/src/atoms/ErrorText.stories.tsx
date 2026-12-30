import type { Meta, StoryObj } from "@storybook/react-vite";
import { ErrorText } from "./ErrorText.tsx";

const meta = {
  title: "DS-A02/ErrorText",
  component: ErrorText,
  args: { id: "e", children: "Seed must be an integer" },
} satisfies Meta<typeof ErrorText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
