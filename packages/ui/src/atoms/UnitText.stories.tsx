import type { Meta, StoryObj } from "@storybook/react-vite";
import { UnitText } from "./UnitText.tsx";

const meta = {
  title: "DS-A02/UnitText",
  component: UnitText,
  args: { value: -5.512345, unit: "eV" },
} satisfies Meta<typeof UnitText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Missing: Story = { args: { value: null } };
