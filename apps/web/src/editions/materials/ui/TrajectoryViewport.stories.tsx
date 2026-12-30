import type { Meta, StoryObj } from "@storybook/react-vite";
import { TrajectoryViewport } from "./TrajectoryViewport.tsx";
import { positions, scene } from "./testdata/frame.ts";

const meta = {
  title: "DS-DM05/TrajectoryViewport",
  component: TrajectoryViewport,
  args: {
    scene, positions, validity: "accepted", selectedIds: [], unwrapped: false, mode: "euclidean", distance: null,
    onSelect: () => {}, onUnwrap: () => {}, onMode: () => {}, onExportCsv: () => {}, onExportTable: () => {}, onExportPng: () => {},
  },
} satisfies Meta<typeof TrajectoryViewport>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoSelection: Story = {};
export const PairMeasured: Story = { args: { selectedIds: [1, 2], distance: Math.SQRT2 } };
export const Partial: Story = { args: { validity: "partial", unwrapped: true } };
