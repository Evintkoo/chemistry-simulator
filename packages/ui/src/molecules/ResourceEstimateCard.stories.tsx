import type { Meta, StoryObj } from "@storybook/react-vite";
import { ResourceEstimateCard } from "./ResourceEstimateCard.tsx";

const meta = {
  title: "DS-M03/ResourceEstimateCard",
  component: ResourceEstimateCard,
  args: { loading: false, estimate: [{ label: "Memory", value: 120, unit: "MiB", limit: 4096 }], warnings: [] },
} satisfies Meta<typeof ResourceEstimateCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Loading: Story = { args: { loading: true } };
export const Invalid: Story = { args: { estimate: [{ label: "Memory", value: 9000, unit: "MiB", limit: 4096 }], warnings: ["Reduce the atom count"] } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
