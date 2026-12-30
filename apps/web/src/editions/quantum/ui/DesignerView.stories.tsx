import type { Meta, StoryObj } from "@storybook/react-vite";
import { DesignerView } from "./DesignerView.tsx";

const meta = { title: "DS-DQ08/DesignerView", component: DesignerView } satisfies Meta<typeof DesignerView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
