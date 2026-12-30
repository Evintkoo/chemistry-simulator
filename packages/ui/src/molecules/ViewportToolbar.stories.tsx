import type { Meta, StoryObj } from "@storybook/react-vite";
import { ViewportToolbar } from "./ViewportToolbar.tsx";

const meta = {
  title: "DS-M03/ViewportToolbar",
  component: ViewportToolbar,
  args: { actions: [{ id: "reset", label: "Reset view", icon: "⟲" }, { id: "cell", label: "Show cell", icon: "▢", pressed: true }], onAction: () => {} },
} satisfies Meta<typeof ViewportToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
