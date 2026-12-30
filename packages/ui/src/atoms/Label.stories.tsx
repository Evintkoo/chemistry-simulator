import type { Meta, StoryObj } from "@storybook/react-vite";
import { Label } from "./Label.tsx";

const meta = {
  title: "DS-A02/Label",
  component: Label,
  render: (args) => (
    <>
      <Label {...args} /> <input id="x" />
    </>
  ),
  args: { htmlFor: "x", children: "Temperature" },
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
