import type { Meta, StoryObj } from "@storybook/react-vite";
import { SearchFilter } from "./SearchFilter.tsx";

const meta = {
  title: "DS-M03/SearchFilter",
  component: SearchFilter,
  args: { query: "", filters: [{ id: "state", label: "State", value: "", options: [{ value: "", label: "Any" }, { value: "failed", label: "Failed" }] }], onQuery: () => {}, onFilter: () => {} },
} satisfies Meta<typeof SearchFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
