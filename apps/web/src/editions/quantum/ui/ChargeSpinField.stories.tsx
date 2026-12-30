import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChargeSpinField } from "./ChargeSpinField.tsx";

const meta = {
  title: "DS-DQ01/ChargeSpinField",
  component: ChargeSpinField,
  args: { charge: "0", multiplicity: "1", electrons: 2, issues: [], onChange: () => {} },
} satisfies Meta<typeof ChargeSpinField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};
export const Invalid: Story = {
  args: { charge: "1", electrons: null, issues: [{ path: "/charge", code: "invalid_value", message: "1 electrons: an even positive number is needed" }] },
};
