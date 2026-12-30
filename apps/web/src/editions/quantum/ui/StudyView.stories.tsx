import type { Meta, StoryObj } from "@storybook/react-vite";
import { scan } from "../testdata/study.ts";
import { StudyView } from "./StudyView.tsx";

const meta = {
  title: "DS-DQ08/StudyView",
  component: StudyView,
  args: { data: { state: "ready", value: scan }, actionError: null, onRetry: () => {}, onDownload: () => {}, onReload: () => {} },
} satisfies Meta<typeof StudyView>;

export default meta;

export const Ready: StoryObj<typeof meta> = {};
export const Loading: StoryObj<typeof meta> = { args: { data: { state: "loading" } } };
