import type { Meta, StoryObj } from "@storybook/react-vite";
import { Radio } from "./Radio.tsx";

const meta = {
  title: "DS-A01/Radio",
  component: Radio,
  args: { name: "ensemble", legend: "Ensemble", value: "nve", options: [{ value: "nve", label: "NVE" }, { value: "nvt", label: "NVT", disabled: true }], onChange: () => {} },
} satisfies Meta<typeof Radio>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
