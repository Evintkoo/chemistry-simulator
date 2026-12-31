import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sheet } from "./Sheet.tsx";

const meta = {
  title: "DS-M03/Sheet",
  component: Sheet,
  args: { open: true, title: "Edit atoms", onClose: () => {}, children: <p>Lattice and replicas</p>, footer: <button type="button" className="ui-btn">Use these atoms</button> },
} satisfies Meta<typeof Sheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Center: Story = { args: { side: "center" } };
