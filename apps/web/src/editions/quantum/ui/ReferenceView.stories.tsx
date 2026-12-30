import type { Meta, StoryObj } from "@storybook/react-vite";
import { entries } from "../testdata/reference.ts";
import { ReferenceView } from "./ReferenceView.tsx";

const meta = {
  title: "DS-DQ08/ReferenceView",
  component: ReferenceView,
  args: { error: null, actionError: null, entries, replay: null, onStartTutorial: () => {}, onReload: () => {} },
} satisfies Meta<typeof ReferenceView>;

export default meta;

export const PassFailNotRun: StoryObj<typeof meta> = {};
export const NothingLoaded: StoryObj<typeof meta> = { args: { entries: [] } };
