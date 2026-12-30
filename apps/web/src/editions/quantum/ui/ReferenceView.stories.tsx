import type { Meta, StoryObj } from "@storybook/react-vite";
import { ReferenceView } from "./ReferenceView.tsx";

const meta = { title: "DS-DQ08/ReferenceView", component: ReferenceView } satisfies Meta<typeof ReferenceView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
