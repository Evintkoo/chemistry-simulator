import type { Meta, StoryObj } from "@storybook/react-vite";
import { MaterialsReferenceView } from "./MaterialsReferenceView.tsx";
import { entries } from "./testdata/reference.ts";

const meta = {
  title: "DS-DM08/MaterialsReferenceView",
  component: MaterialsReferenceView,
  args: { entries, downloads: [{ name: "two-particle.extxyz", href: "#" }], onStartTutorial: () => {} },
} satisfies Meta<typeof MaterialsReferenceView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PassFailNotRun: Story = {};
export const NothingLoaded: Story = { args: { entries: [] } };
