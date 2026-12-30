import type { Meta, StoryObj } from "@storybook/react-vite";
import { Tooltip } from "./Tooltip.tsx";

const meta = {
  title: "DS-A02/Tooltip",
  component: Tooltip,
  args: { content: "Reset the camera", children: <button type="button">Reset</button> },
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
