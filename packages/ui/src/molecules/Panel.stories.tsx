import type { Meta, StoryObj } from "@storybook/react-vite";
import { Panel } from "./Panel.tsx";

const meta = {
  title: "DS-M03/Panel",
  component: Panel,
  args: { title: "Energy", children: <p>Total energy is conserved.</p> },
} satisfies Meta<typeof Panel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
