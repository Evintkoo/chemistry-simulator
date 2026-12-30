import type { Meta, StoryObj } from "@storybook/react-vite";
import { QuantityField } from "./QuantityField.tsx";

const meta = {
  title: "DS-M01/QuantityField",
  component: QuantityField,
  args: { id: "d", label: "Bond length", raw: "1.4", unit: "bohr", allowedUnits: ["bohr", "angstrom"], errors: [], onChange: () => {}, onUnitChange: () => {} },
} satisfies Meta<typeof QuantityField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Invalid: Story = { args: { raw: "-1", errors: ["Must be positive"] } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
