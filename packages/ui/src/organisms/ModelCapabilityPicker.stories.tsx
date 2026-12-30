import type { Meta, StoryObj } from "@storybook/react-vite";
import { noop } from "../testdata/organisms.ts";
import { ModelCapabilityPicker } from "./ModelCapabilityPicker.tsx";

const meta = {
  title: "DS-O02/ModelCapabilityPicker",
  component: ModelCapabilityPicker,
  args: { value: "rhf", onChange: noop, options: [{ value: "rhf", label: "RHF", reason: "Closed shells only" }, { value: "uhf", label: "UHF", reason: "Not supported by this worker", disabled: true }] },
} satisfies Meta<typeof ModelCapabilityPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
