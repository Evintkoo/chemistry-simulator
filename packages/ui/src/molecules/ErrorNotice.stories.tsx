import type { Meta, StoryObj } from "@storybook/react-vite";
import { ErrorNotice } from "./ErrorNotice.tsx";

const meta = {
  title: "DS-M03/ErrorNotice",
  component: ErrorNotice,
  args: { title: "Could not submit the run", code: "queue_full", traceId: "tr-91f2", onRetry: () => {} },
} satisfies Meta<typeof ErrorNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Offline: Story = { args: { code: "network", traceId: null } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
