import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScanStartView } from "./ScanStartView.tsx";

const meta = { title: "DS-DQ08/ScanStartView", component: ScanStartView } satisfies Meta<typeof ScanStartView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
