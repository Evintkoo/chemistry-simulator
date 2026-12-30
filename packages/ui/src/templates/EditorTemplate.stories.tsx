import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorTemplate } from "./EditorTemplate.tsx";

const meta = {
  title: "DS-T01/EditorTemplate",
  component: EditorTemplate,
  args: { heading: "Structure", toolbar: <button type="button" className="ui-btn">Undo</button>, viewport: <p>Viewport slot</p>, table: <p>Table slot</p> },
} satisfies Meta<typeof EditorTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Phone: Story = { globals: { viewport: { value: "w360" } } };
export const Tablet: Story = { globals: { viewport: { value: "w768" } } };
export const Laptop: Story = { globals: { viewport: { value: "w1024" } } };
export const Desktop: Story = { globals: { viewport: { value: "w1440" } } };
