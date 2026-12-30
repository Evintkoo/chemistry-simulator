import type { Meta, StoryObj } from "@storybook/react-vite";
import { noop, references } from "../testdata/organisms.ts";
import { ReferencePanel } from "./ReferencePanel.tsx";

const meta = {
  title: "DS-O05/ReferencePanel",
  component: ReferencePanel,
  args: { entries: references, replay: { href: "#replay", label: "Replay the reference run" }, onStartTutorial: noop },
} satisfies Meta<typeof ReferencePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
