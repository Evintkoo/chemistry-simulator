import type { Meta, StoryObj } from "@storybook/react-vite";
import { noop } from "../testdata/organisms.ts";
import { ExportDialog } from "./ExportDialog.tsx";

const meta = {
  title: "DS-O05/ExportDialog",
  component: ExportDialog,
  args: { open: true, attempts: [{ id: "a1", label: "Run 1", selected: true }], status: "idle", sha256: null, href: null, onToggle: noop, onStart: noop, onClose: noop },
} satisfies Meta<typeof ExportDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Succeeded: Story = { args: { status: "succeeded", sha256: "9f86d081", href: "#zip" } };
