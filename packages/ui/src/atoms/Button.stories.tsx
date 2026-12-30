import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Button } from "./Button.tsx";

const meta = {
  title: "DS-A01/Button",
  component: Button,
  args: { variant: "primary", children: "Run", onPress: () => {} },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole("button")).toHaveFocus();
  },
};
export const Disabled: Story = { args: { disabled: true, disabledReason: "Server not reachable" } };
export const Busy: Story = { args: { busy: true } };
