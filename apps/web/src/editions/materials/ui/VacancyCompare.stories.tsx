import type { Meta, StoryObj } from "@storybook/react-vite";
import { VacancyCompare } from "./VacancyCompare.tsx";

const trace = {
  x: { id: "step", label: "step", unit: "1", values: [0, 1, 2] },
  y: [{ id: "energy", label: "energy", unit: "epsilon", values: [-10, -11, -11.2] }],
};
const run = { title: "Pristine", attemptId: "a", validity: "accepted" as const, limitations: [], trace, geometry: null, viewport: null };
const meta = {
  title: "DS-DM07/VacancyCompare",
  component: VacancyCompare,
  args: {
    runs: [run], displacements: [{ id: 2, distance: 1.2, displacement: 0.01 }], blocked: null, busy: false,
    formation: { kind: "ready", energy: 6.5, maxDisplacement: 0.01 }, onCompute: () => {}, onCsv: () => {}, onPng: () => {},
  },
} satisfies Meta<typeof VacancyCompare>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
export const Blocked: Story = { args: { formation: { kind: "none" }, blocked: "Relaxation did not converge (vacancy)" } };
export const Running: Story = { args: { formation: { kind: "pending", state: "running" }, blocked: "The analysis is already running" } };
