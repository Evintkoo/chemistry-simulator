import type { Meta, StoryObj } from "@storybook/react-vite";
import { Select } from "./Select.tsx";

const meta = {
  title: "DS-A01/Select",
  component: Select,
  render: (args) => (
    <label>
      Unit <Select {...args} />
    </label>
  ),
  args: { id: "unit", value: "bohr", options: [{ value: "bohr", label: "bohr" }, { value: "angstrom", label: "angstrom" }], onChange: () => {} },
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true } };
