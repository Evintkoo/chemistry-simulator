import type { Meta, StoryObj } from "@storybook/react-vite";
import { run, scfViewProps } from "../testdata/scf.ts";
import { ScfRunView } from "./ScfRunView.tsx";

const meta = { title: "DS-DQ08/ScfRunView", component: ScfRunView, args: scfViewProps } satisfies Meta<typeof ScfRunView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Finished: Story = {};
export const Running: Story = { args: { run: { ...run, state: "running", validity: null } } };
