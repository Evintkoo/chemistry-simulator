import type { Meta, StoryObj } from "@storybook/react-vite";
import { Menu } from "./Menu.tsx";

const meta = {
  title: "DS-M03/Menu",
  component: Menu,
  args: { label: "Actions for Water", align: "start", items: [{ id: "r", label: "Rename" }, { id: "d", label: "Delete", danger: true }] },
} satisfies Meta<typeof Menu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
