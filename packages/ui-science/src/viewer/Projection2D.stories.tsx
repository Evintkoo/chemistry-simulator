import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Projection2D } from "./Projection2D.tsx";
import { atom, scene } from "./testdata/atoms.ts";

const meta = {
  title: "DS-O01/Projection2D",
  component: Projection2D,
  args: { label: "Structure", scene: scene([atom(1), atom(2, [1.2, 0.4, 0])]), selectedIds: [2], onSelect: () => {} },
} satisfies Meta<typeof Projection2D>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoAtoms: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("img", { name: "Structure" })).toBeVisible();
  },
};
