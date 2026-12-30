import type { Meta, StoryObj } from "@storybook/react-vite";
import { MaterialsEditorView } from "./MaterialsEditorView.tsx";

const none = () => {};
const meta = {
  title: "DS-DM08/MaterialsEditorView",
  component: MaterialsEditorView,
  args: {
    editor: <p>Editor</p>, lattice: <p>Lattice parameters</p>,
    importing: { cell: ["", "", ""], preview: null, cellError: null, rejected: null, busy: false, onCell: none, onFile: none, onReject: none, onUse: none },
    issues: [], notice: null, conflict: false, staleDraft: false, commitBlocked: null, committing: false,
    onCommit: none, onUseServer: none, onKeepMine: none, onApplyDraft: none, onDownloadPng: none,
  },
} satisfies Meta<typeof MaterialsEditorView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Conflict: Story = { args: { conflict: true, commitBlocked: "Resolve the draft conflict first" } };
export const StaleDraft: Story = { args: { staleDraft: true } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
