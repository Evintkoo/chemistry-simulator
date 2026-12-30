import type { Meta, StoryObj } from "@storybook/react-vite";
import { StudyView } from "./StudyView.tsx";

const meta = { title: "DS-DQ08/StudyView", component: StudyView } satisfies Meta<typeof StudyView>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
