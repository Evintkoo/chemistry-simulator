import type { Meta, StoryObj } from "@storybook/react-vite";
import { compare } from "../testdata/organisms.ts";
import { ComparePanel } from "./ComparePanel.tsx";

const meta = {
  title: "DS-O05/ComparePanel",
  component: ComparePanel,
  args: compare,
} satisfies Meta<typeof ComparePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Incompatible: Story = { args: { incompatible: [{ code: "model", message: "Sigma differs" }] } };
