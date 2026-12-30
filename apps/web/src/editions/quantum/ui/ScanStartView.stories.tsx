import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScanStartView } from "./ScanStartView.tsx";

const meta = {
  title: "DS-DQ08/ScanStartView",
  component: ScanStartView,
  args: { error: null, actionError: null, busy: false, gate: { enabled: true }, onSubmit: () => {}, onReload: () => {} },
} satisfies Meta<typeof ScanStartView>;

export default meta;

export const Ready: StoryObj<typeof meta> = {};
export const NotHydrogen: StoryObj<typeof meta> = { args: { gate: { enabled: false, reason: "Bond scan supports H2 only" } } };
