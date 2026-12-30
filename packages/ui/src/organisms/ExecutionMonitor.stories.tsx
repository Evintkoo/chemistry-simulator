import type { Meta, StoryObj } from "@storybook/react-vite";
import { monitor } from "../testdata/organisms.ts";
import { ExecutionMonitor } from "./ExecutionMonitor.tsx";

const meta = {
  title: "DS-O03/ExecutionMonitor",
  component: ExecutionMonitor,
  args: monitor,
} satisfies Meta<typeof ExecutionMonitor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Stale: Story = { args: { network: { status: "stale", lastConfirmedAt: 0 }, denyReason: "Server not reachable", canCancel: false } };
