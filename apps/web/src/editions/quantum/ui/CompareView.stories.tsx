import type { Meta, StoryObj } from "@storybook/react-vite";
import { differing } from "../testdata/compare.ts";
import { CompareView } from "./CompareView.tsx";

const meta = {
  title: "DS-DQ08/CompareView", component: CompareView, args: { data: { state: "ready", value: differing }, names: ["A · detail sto-3g", "B · detail 6-31g"], onReload: () => {} },
} satisfies Meta<typeof CompareView>;

export default meta;

export const DifferentModels: StoryObj<typeof meta> = {};
