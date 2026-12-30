import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConfirmAction } from "./ConfirmAction.tsx";

const meta = {
  title: "DS-M03/ConfirmAction",
  component: ConfirmAction,
  args: { label: "Delete", title: "Delete this project?", body: "It can be restored for 30 days.", onConfirm: () => {} },
} satisfies Meta<typeof ConfirmAction>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true, disabledReason: "A run is active" } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
