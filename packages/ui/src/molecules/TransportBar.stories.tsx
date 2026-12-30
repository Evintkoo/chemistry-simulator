import type { Meta, StoryObj } from "@storybook/react-vite";
import { TransportBar } from "./TransportBar.tsx";

const meta = {
  title: "DS-M03/TransportBar",
  component: TransportBar,
  args: { paused: false, onPausedChange: () => {}, progress: 0.4, speed: { value: "1", options: [{ value: "1", label: "1x" }, { value: "0", label: "Full speed" }], onChange: () => {} } },
} satisfies Meta<typeof TransportBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Replay: Story = { args: { paused: true, scrubber: { value: 3, max: 10, valueText: "Frame 4 of 11", onChange: () => {} } } };
