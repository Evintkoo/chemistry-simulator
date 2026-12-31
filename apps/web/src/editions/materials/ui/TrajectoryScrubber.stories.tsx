import type { Meta, StoryObj } from "@storybook/react-vite";
import { TrajectoryScrubber } from "./TrajectoryScrubber.tsx";

const meta = {
  title: "DS-DM04/TrajectoryScrubber",
  component: TrajectoryScrubber,
  args: {
    count: 160, index: 0, playing: false, state: "ready",
    onSeek: () => {}, onPlay: () => {}, onPause: () => {},
  },
} satisfies Meta<typeof TrajectoryScrubber>;

export default meta;
type Story = StoryObj<typeof meta>;

export const First: Story = {};
export const Middle: Story = { args: { index: 79, playing: true } };
export const Last: Story = { args: { index: 159 } };
export const Streaming: Story = { args: { state: "loading" } };
export const Missing: Story = { args: { state: "missing", count: 0 } };
