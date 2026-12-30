import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { Scene3D } from "./Scene3D.tsx";
import { atom, scene } from "./testdata/atoms.ts";

const meta = {
  title: "DS-O01/Scene3D",
  component: Scene3D,
  args: { label: "Structure", scene: scene([atom(1), atom(2, [1.2, 0, 0])]), selectedIds: [], onSelect: () => {} },
  decorators: [(Story) => <div style={{ width: 400, height: 400 }}><Story /></div>],
} satisfies Meta<typeof Scene3D>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoAtoms: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("canvas")).not.toBeNull();
  },
};
