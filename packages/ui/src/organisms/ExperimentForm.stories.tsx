import type { Meta, StoryObj } from "@storybook/react-vite";
import { noop } from "../testdata/organisms.ts";
import { ExperimentForm } from "./ExperimentForm.tsx";

const meta = {
  title: "DS-O02/ExperimentForm",
  component: ExperimentForm,
  args: { sections: [{ id: "s", title: "Sampling", content: <label>Steps <input className="ui-input" defaultValue="1000" /></label> }], issues: [], estimate: { loading: false, estimate: null, warnings: [] }, submitting: false, blockedReason: null, onSubmit: noop },
} satisfies Meta<typeof ExperimentForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Invalid: Story = { args: { issues: [{ path: "/steps", code: "range", message: "Steps must be positive" }] } };
export const Offline: Story = { args: { blockedReason: "Server not reachable" } };
