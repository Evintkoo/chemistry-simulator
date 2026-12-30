import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { IconButton } from "./IconButton.tsx";

const meta = {
  title: "DS-A01/IconButton",
  component: IconButton,
  args: { variant: "secondary", label: "Reset view", icon: "⟲", onPress: () => {} },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole("button", { name: "Reset view" })).toHaveFocus();
  },
};
export const Disabled: Story = { args: { disabled: true, disabledReason: "No structure" } };
