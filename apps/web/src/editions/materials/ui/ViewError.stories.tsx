import type { Meta, StoryObj } from "@storybook/react-vite";
import { ViewError } from "./ViewError.tsx";

const meta = {
  title: "DS-DM06/ViewError",
  component: ViewError,
  args: { error: { code: "integrity", status: 500, traceId: "t1", message: "damaged", recoverable: false, issues: [] }, onRetry: () => {} },
} satisfies Meta<typeof ViewError>;

export default meta;
export const Integrity: StoryObj<typeof meta> = {};
