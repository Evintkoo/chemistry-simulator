import type { Meta, StoryObj } from "@storybook/react-vite";
import { noop } from "../testdata/organisms.ts";
import { ShellNav } from "./ShellNav.tsx";

const meta = {
  title: "DS-O03/ShellNav",
  component: ShellNav,
  args: { edition: "materials", onEditionChange: noop, items: [{ label: "Projects", href: "#projects", current: true }, { label: "Queue", href: "#jobs", current: false }] },
} satisfies Meta<typeof ShellNav>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
