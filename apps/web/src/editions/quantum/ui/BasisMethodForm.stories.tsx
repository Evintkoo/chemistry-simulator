import type { Meta, StoryObj } from "@storybook/react-vite";
import { formProps } from "../testdata/basis.ts";
import { BasisMethodForm } from "./BasisMethodForm.tsx";

const meta = { title: "DS-DQ03/BasisMethodForm", component: BasisMethodForm, args: formProps } satisfies Meta<typeof BasisMethodForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Valid: Story = {};
export const OverLimit: Story = {
  args: {
    aoCount: 68, blockedReason: "68 basis functions; at most 64",
    issues: [{ path: "/basis", code: "budget_exceeded", message: "68 basis functions; at most 64" }],
  },
};
export const ServerRejection: Story = { args: { validated: "The server refused this recipe." } };
