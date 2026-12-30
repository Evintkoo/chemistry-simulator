import type { Meta, StoryObj } from "@storybook/react-vite";
import { FileDropzone } from "./FileDropzone.tsx";

const meta = {
  title: "DS-M03/FileDropzone",
  component: FileDropzone,
  args: { accept: [".xyz", ".extxyz"], maxBytes: 67108864, onFile: () => {}, onReject: () => {} },
} satisfies Meta<typeof FileDropzone>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
