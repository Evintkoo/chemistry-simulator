import type { Meta, StoryObj } from "@storybook/react-vite";
import { MaterialsCompareView } from "./MaterialsCompareView.tsx";
import { model } from "./testdata/compare.ts";

const meta = {
  title: "DS-DM08/MaterialsCompareView",
  component: MaterialsCompareView,
  args: {
    ...model, validity: "accepted", limitations: ["generic reduced LJ model"],
    compute: { disabledReason: null, busy: false, onCompute: () => {} }, onExportCsv: () => {}, onExportPng: () => {},
  },
} satisfies Meta<typeof MaterialsCompareView>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
