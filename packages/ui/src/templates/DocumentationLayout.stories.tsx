import type { Meta, StoryObj } from "@storybook/react-vite";
import { DocumentationLayout } from "./DocumentationLayout.tsx";

const meta = {
  title: "DS-T01/DocumentationLayout",
  component: DocumentationLayout,
  args: { heading: "Page title", children: <p>Page content</p> },
} satisfies Meta<typeof DocumentationLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Phone: Story = { globals: { viewport: { value: "w360" } } };
export const Tablet: Story = { globals: { viewport: { value: "w768" } } };
export const Laptop: Story = { globals: { viewport: { value: "w1024" } } };
export const Desktop: Story = { globals: { viewport: { value: "w1440" } } };
