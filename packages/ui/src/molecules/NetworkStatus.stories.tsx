import type { Meta, StoryObj } from "@storybook/react-vite";
import { NetworkStatus } from "./NetworkStatus.tsx";

const meta = {
  title: "DS-M03/NetworkStatus",
  component: NetworkStatus,
  args: { status: "live", lastConfirmedAt: null },
} satisfies Meta<typeof NetworkStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Offline: Story = { args: { status: "offline", lastConfirmedAt: 0 } };
export const Stale: Story = { args: { status: "stale", lastConfirmedAt: 0 } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
