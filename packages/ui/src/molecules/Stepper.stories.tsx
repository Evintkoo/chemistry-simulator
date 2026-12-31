import type { Meta, StoryObj } from "@storybook/react-vite";
import { Stepper } from "./Stepper.tsx";

const meta = {
  title: "DS-M01/Stepper",
  component: Stepper,
  args: { label: "Atoms", value: 256, options: [256, 500, 864], help: "More atoms take longer.", onChange: () => {} },
} satisfies Meta<typeof Stepper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Changed: Story = { args: { value: 500, was: "256" } };
