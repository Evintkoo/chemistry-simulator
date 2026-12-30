import type { Meta, StoryObj } from "@storybook/react-vite";
import { RunStatus } from "./RunStatus.tsx";

const meta = {
  title: "DS-M02/RunStatus",
  component: RunStatus,
  args: { state: "running", phase: "sampling", progress: 0.4 },
} satisfies Meta<typeof RunStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Unknown: Story = { args: { progress: null } };
export const Failed: Story = { args: { state: "failed", phase: null, progress: null } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
