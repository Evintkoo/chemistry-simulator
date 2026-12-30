import type { Meta, StoryObj } from "@storybook/react-vite";
import { DomainInspector } from "./DomainInspector.tsx";

const meta = {
  title: "DS-O01/DomainInspector",
  component: DomainInspector,
  args: { title: "Structure", limits: ["At most 32768 atoms"], sections: [{ id: "box", title: "Box", rows: [{ label: "Length", value: "10.5", unit: "sigma" }] }] },
} satisfies Meta<typeof DomainInspector>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
