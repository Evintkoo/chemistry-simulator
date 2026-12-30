import type { Meta, StoryObj } from "@storybook/react-vite";
import { scfData } from "../testdata/scf.ts";
import { SCFMonitor } from "./SCFMonitor.tsx";

const meta = {
  title: "DS-DQ04/SCFMonitor",
  component: SCFMonitor,
  args: { state: "running", running: true, maxIterations: 100, rows: scfData.trace },
} satisfies Meta<typeof SCFMonitor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {};
export const Converged: Story = { args: { state: "succeeded", running: false } };
export const Nonconverged: Story = { args: { state: "nonconverged", running: false, maxIterations: 2 } };
export const Failed: Story = { args: { state: "failed", running: false, rows: [] } };
