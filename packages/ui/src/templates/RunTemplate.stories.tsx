import type { Meta, StoryObj } from "@storybook/react-vite";
import { RunTemplate } from "./RunTemplate.tsx";

const meta = {
  title: "DS-T01/RunTemplate",
  component: RunTemplate,
  args: { heading: "Argon melt: md", status: <span>Running</span>, view: "status", onView: () => {}, views: [{ id: "status", label: "Status", content: <p>Sampling</p> }, { id: "data", label: "Data", content: <p>Values</p> }] },
} satisfies Meta<typeof RunTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Phone: Story = { globals: { viewport: { value: "w360" } } };
export const Tablet: Story = { globals: { viewport: { value: "w768" } } };
export const Laptop: Story = { globals: { viewport: { value: "w1024" } } };
export const Desktop: Story = { globals: { viewport: { value: "w1440" } } };
