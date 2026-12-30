import type { Meta, StoryObj } from "@storybook/react-vite";
import { SaveState } from "./SaveState.tsx";

const meta = {
  title: "DS-M03/SaveState",
  component: SaveState,
  args: { state: "saved", onReload: () => {} },
} satisfies Meta<typeof SaveState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Saving: Story = { args: { state: "saving" } };
export const Conflict: Story = { args: { state: "conflict" } };
export const Failed: Story = { args: { state: "failed" } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
