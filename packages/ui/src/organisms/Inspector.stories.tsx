import type { Meta, StoryObj } from "@storybook/react-vite";
import { Inspector } from "./Inspector.tsx";
import { InspectorSection } from "./Inspector.tsx";

const meta = {
  title: "DS-O01/Inspector",
  component: Inspector,
  args: { label: "Inspector", children: (
    <>
      <InspectorSection title="Setup">Temperature and density</InspectorSection>
      <InspectorSection title="More settings" collapsible>Seed</InspectorSection>
    </>
  ) },
} satisfies Meta<typeof Inspector>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
