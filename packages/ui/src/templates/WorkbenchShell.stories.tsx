import type { Meta, StoryObj } from "@storybook/react-vite";
import { WorkbenchShell } from "./WorkbenchShell.tsx";

const meta = {
  title: "DS-T01/WorkbenchShell",
  component: WorkbenchShell,
  parameters: { layout: "fullscreen" },
  args: { edition: "materials", topBar: { breadcrumb: "Materials", queueState: "1 running, 0 queued" }, nav: <a href="#projects">Projects</a>, inspector: { title: "Inspector", content: <p>Box length 10.5 sigma</p> }, bottom: { title: "Events", content: <p>Sampling</p> }, children: <h1>Argon melt</h1> },
} satisfies Meta<typeof WorkbenchShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Phone: Story = { globals: { viewport: { value: "w360" } } };
export const Tablet: Story = { globals: { viewport: { value: "w768" } } };
export const Laptop: Story = { globals: { viewport: { value: "w1024" } } };
export const Desktop: Story = { globals: { viewport: { value: "w1440" } } };
