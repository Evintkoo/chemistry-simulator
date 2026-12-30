import type { Meta, StoryObj } from "@storybook/react-vite";
import { starterMc, starterNve, starterRelax } from "../model/templates.ts";
import { LJRecipeForm } from "./LJRecipeForm.tsx";

const none = () => {};
const meta = {
  title: "DS-DM03/LJRecipeForm",
  component: LJRecipeForm,
  args: {
    value: starterNve, issues: [], submitting: false, blockedReason: null, validated: null,
    estimate: { loading: false, estimate: [{ label: "Memory", value: 21, unit: "MiB", limit: 1024 }], warnings: [] },
    onChange: none, onTemplate: none, onValidate: none, onSubmit: none,
  },
} satisfies Meta<typeof LJRecipeForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Nve: Story = {};
export const MonteCarlo: Story = { args: { value: starterMc } };
export const Relaxation: Story = { args: { value: starterRelax } };
export const ServerRejection: Story = {
  args: {
    value: { ...starterNve, cutoff: "3.3" },
    validated: "The server refuses these settings",
    issues: [{ path: "/model/cutoff", code: "invalid_value", message: "cutoff + skin exceeds half the shortest box side" }],
  },
};
