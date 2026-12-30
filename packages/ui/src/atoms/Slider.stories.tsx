import type { Meta, StoryObj } from "@storybook/react-vite";
import { Slider } from "./Slider.tsx";

const meta = {
  title: "DS-A01/Slider",
  component: Slider,
  args: { id: "frame", label: "Frame", value: 3, min: 0, max: 10, step: 1, valueText: "Frame 3 of 10", onChange: () => {} },
} satisfies Meta<typeof Slider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
