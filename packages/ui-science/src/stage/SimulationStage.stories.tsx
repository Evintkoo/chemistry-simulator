import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { SimulationStage } from "./SimulationStage.tsx";
import { densityData, liquidData } from "./testdata/data.ts";

const meta = {
  title: "DS-O01/SimulationStage",
  component: SimulationStage,
  args: { label: "Liquid", data: liquidData(0), height: 480 },
} satisfies Meta<typeof SimulationStage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Particles: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("toolbar")).toBeVisible();
  },
};
export const ElectronCloud: Story = { args: { label: "Water", data: densityData } };
export const Waiting: Story = { args: { data: null, empty: "Waiting for the engine." } };
