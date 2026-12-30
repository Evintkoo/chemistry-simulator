import type { Meta, StoryObj } from "@storybook/react-vite";
import { scan } from "../testdata/study.ts";
import { BondScan } from "./BondScan.tsx";

const meta = {
  title: "DS-DQ07/BondScan", component: BondScan, args: { ...scan, relativeTo: "none", onRelativeTo: () => {}, onDownload: () => {} },
} satisfies Meta<typeof BondScan>;

export default meta;

export const Gap: StoryObj<typeof meta> = {};
export const Relative: StoryObj<typeof meta> = { args: { relativeTo: "minimum" } };
export const Running: StoryObj<typeof meta> = {
  args: {
    study: { ...scan.study, points: scan.study.points.map((p) => ({ ...p, attempt: { ...p.attempt, state: "running", validity: null } })) },
    summaries: new Map(),
  },
};
