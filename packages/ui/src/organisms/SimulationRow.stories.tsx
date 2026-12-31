import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatusChip } from "../molecules/StatusChip.tsx";
import { SimulationList, SimulationRow } from "./SimulationRow.tsx";

const when = { iso: "2026-12-30T10:00:00Z", text: "30 Dec, 17:00" };
const chip = <StatusChip state="succeeded" validity="accepted" />;

const meta = {
  title: "DS-O03/SimulationRow",
  component: SimulationRow,
  args: { name: "Crystal melting", href: "#", setupLine: "Molecular dynamics · 256 atoms · T 1.4", chip, when, menu: [{ id: "r", label: "Rename" }], picture: <span /> },
  decorators: [(Story) => <SimulationList label="Today"><Story /></SimulationList>],
} satisfies Meta<typeof SimulationRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Selecting: Story = { args: { selection: { selected: true, onChange: () => {} } } };
export const Expanded: Story = {
  args: { expand: { open: true, onToggle: () => {}, runs: [{ id: "a", title: "Run 2", setupLine: "T 1.4 · 1000 steps", chip, when, href: "#", onRunAgain: () => {} }] } },
};
