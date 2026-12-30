import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { StagePreview } from "./StagePreview.tsx";
import { waterData } from "./testdata/data.ts";

const meta = {
  title: "DS-O01/StagePreview",
  component: StagePreview,
  args: { label: "Water", data: waterData },
} satisfies Meta<typeof StagePreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Card: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: "Water" })).toBeVisible();
  },
};
