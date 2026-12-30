import type { Meta, StoryObj } from "@storybook/react-vite";
import { designerProps } from "../testdata/basis.ts";
import { DesignerView } from "./DesignerView.tsx";

const meta = { title: "DS-DQ08/DesignerView", component: DesignerView, args: designerProps } satisfies Meta<typeof DesignerView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
export const NoStructure: Story = { args: { data: { state: "ready", value: { structure: null, draft: null, recipeBase: null, name: "Water" } } } };
