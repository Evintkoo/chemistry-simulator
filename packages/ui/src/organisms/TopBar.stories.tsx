import type { Meta, StoryObj } from "@storybook/react-vite";
import { TopBar } from "./TopBar.tsx";

const meta = {
  title: "DS-O02/TopBar",
  component: TopBar,
  args: {
    links: [{ label: "Home", href: "/", current: true }, { label: "My simulations", href: "/simulations", current: false }, { label: "Compare", href: "/compare", current: false }],
    endLinks: [{ label: "Help", href: "/docs", current: false }, { label: "Preferences", href: "/settings", current: false }],
    running: { text: "1 running", href: "/simulations?state=running" },
  },
} satisfies Meta<typeof TopBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Idle: Story = { args: { running: null } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
