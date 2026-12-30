import type { Meta, StoryObj } from "@storybook/react-vite";
import { Code } from "./Code.tsx";

const meta = {
  title: "DS-A02/Code",
  component: Code,
  args: { children: "sha256:9f86d081884c7d65" },
} satisfies Meta<typeof Code>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
