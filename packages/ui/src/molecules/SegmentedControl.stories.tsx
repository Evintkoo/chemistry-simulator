import type { Meta, StoryObj } from "@storybook/react-vite";
import { SegmentedControl } from "./SegmentedControl.tsx";

const meta = {
  title: "DS-M03/SegmentedControl",
  component: SegmentedControl,
  args: { label: "Speed", value: "1", showLabel: true, options: [{ value: "1", label: "1x" }, { value: "4", label: "4x" }, { value: "0", label: "Full speed" }], onChange: () => {} },
} satisfies Meta<typeof SegmentedControl>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
