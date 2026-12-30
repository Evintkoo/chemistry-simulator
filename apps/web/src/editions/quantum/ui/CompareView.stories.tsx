import type { Meta, StoryObj } from "@storybook/react-vite";
import { CompareView } from "./CompareView.tsx";

const meta = { title: "DS-DQ08/CompareView", component: CompareView } satisfies Meta<typeof CompareView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
