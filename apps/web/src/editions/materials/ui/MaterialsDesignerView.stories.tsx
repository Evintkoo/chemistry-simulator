import type { Meta, StoryObj } from "@storybook/react-vite";
import { limits } from "../content.ts";
import { MaterialsDesignerView } from "./MaterialsDesignerView.tsx";

const meta = {
  title: "DS-DM08/MaterialsDesignerView",
  component: MaterialsDesignerView,
  args: {
    structure: null, form: <p>Form</p>, panels: null, notice: null, staleDraft: false, onApplyDraft: () => {},
    inspector: { title: "Structure and model", limits, sections: [] },
  },
} satisfies Meta<typeof MaterialsDesignerView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const StaleDraft: Story = { args: { staleDraft: true } };
