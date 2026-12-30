import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnalysisPanel } from "./AnalysisPanel.tsx";
import { msd } from "./testdata/analysis.ts";

const meta = {
  title: "DS-DM06/AnalysisPanel",
  component: AnalysisPanel,
  args: {
    kind: "msd", state: { kind: "not_computed" }, validity: "accepted", limitations: [],
    compute: { disabledReason: null, busy: false, onCompute: () => {} }, onExportCsv: () => {}, onExportPng: () => {},
  },
} satisfies Meta<typeof AnalysisPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NotComputed: Story = {};
export const Running: Story = { args: { state: { kind: "running", attemptId: "a1" } } };
export const Unavailable: Story = { args: { state: { kind: "ready", value: msd }, diffusion: { reason: "fewer than 100 frames or a fit window under 10 lags" } } };
