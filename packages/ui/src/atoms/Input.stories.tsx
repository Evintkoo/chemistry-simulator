import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input } from "./Input.tsx";

const meta = {
  title: "DS-A01/Input",
  component: Input,
  render: (args) => (
    <label>
      Name <Input {...args} />
    </label>
  ),
  args: { id: "name", value: "argon", onChange: () => {} },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const ReadOnly: Story = { args: { readOnly: true } };
export const Invalid: Story = { args: { invalid: true } };
