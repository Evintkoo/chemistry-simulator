import type { Meta, StoryObj } from "@storybook/react-vite";
import { FilterBar } from "./FilterBar.tsx";

const meta = {
  title: "DS-M04/FilterBar",
  component: FilterBar,
  args: {
    search: { label: "Search", value: "", onChange: () => {} },
    segments: [{ label: "Kind", value: "", options: [{ value: "", label: "All" }, { value: "materials", label: "Box" }, { value: "quantum", label: "Molecule" }], onChange: () => {} }],
    picks: [{ label: "Show", value: "active", options: [{ value: "active", label: "Active" }, { value: "deleted", label: "Deleted" }], onChange: () => {} }],
    children: <button type="button" className="ui-btn" data-variant="secondary">Select</button>,
  },
} satisfies Meta<typeof FilterBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
