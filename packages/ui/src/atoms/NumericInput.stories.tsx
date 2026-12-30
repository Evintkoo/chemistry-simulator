import type { Meta, StoryObj } from "@storybook/react-vite";
import { NumericInput } from "./NumericInput.tsx";

const meta = {
  title: "DS-A01/NumericInput",
  component: NumericInput,
  render: (args) => (
    <label>
      Time step <NumericInput {...args} />
    </label>
  ),
  args: { id: "dt", rawValue: "0.005", step: 0.001, onChange: () => {} },
} satisfies Meta<typeof NumericInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const NotFinite: Story = { args: { rawValue: "1e999" } };
export const Disabled: Story = { args: { disabled: true } };
