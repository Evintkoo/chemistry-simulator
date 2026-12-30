import type { Meta, StoryObj } from "@storybook/react-vite";
import { ModelLimits } from "./ModelLimits.tsx";

const meta = {
  title: "DS-DM06/ModelLimits",
  component: ModelLimits,
  args: { limitations: ["generic reduced LJ model"] },
} satisfies Meta<typeof ModelLimits>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
