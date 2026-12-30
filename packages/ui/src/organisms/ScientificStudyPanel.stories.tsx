import type { Meta, StoryObj } from "@storybook/react-vite";
import { study } from "../testdata/organisms.ts";
import { ScientificStudyPanel } from "./ScientificStudyPanel.tsx";

const meta = {
  title: "DS-O03/ScientificStudyPanel",
  component: ScientificStudyPanel,
  args: study,
} satisfies Meta<typeof ScientificStudyPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
