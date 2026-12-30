import type { Meta, StoryObj } from "@storybook/react-vite";
import { noop, queueRow } from "../testdata/organisms.ts";
import { RunQueue } from "./RunQueue.tsx";

const meta = {
  title: "DS-O03/RunQueue",
  component: RunQueue,
  args: { rows: [queueRow], onOpen: noop, onCancel: noop, onRetry: noop, onResume: noop },
} satisfies Meta<typeof RunQueue>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Empty: Story = { args: { rows: [] } };
