import type { Meta, StoryObj } from "@storybook/react-vite";
import { SliderField } from "./SliderField.tsx";

const meta = {
  title: "DS-M01/SliderField",
  component: SliderField,
  args: { label: "Temperature", unit: "ε/kB", value: "1.4", min: 0.1, max: 5, step: 0.1, help: "Higher is hotter: the atoms start out faster.", onChange: () => {} },
} satisfies Meta<typeof SliderField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Changed: Story = { args: { value: "2", was: "1.4" } };
export const Invalid: Story = { args: { value: "9", error: "Use a value from 0.1 to 5." } };
