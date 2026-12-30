import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { cube, gaussian, sample } from "../fields/testdata/grid.ts";
import { signedLobes } from "../fields/marchingTetrahedra.ts";
import { atom, scene } from "./testdata/atoms.ts";
import { Viewport } from "./Viewport.tsx";

const many = (n: number) =>
  scene(Array.from({ length: n }, (_, i) => atom(i, [i % 40, Math.floor(i / 40) % 40, Math.floor(i / 1600)])));

const grid = cube(32);
const lobes = signedLobes(sample(grid, (x, y, z) => x * gaussian(x, y, z)), grid, 0.1);
const orbital = {
  ...scene([atom(1)]),
  meshes: lobes.ok
    ? [
        { id: "positive", mesh: lobes.value.positive, color: "#D55E00", label: "positive phase" },
        { id: "negative", mesh: lobes.value.negative, color: "#0072B2", label: "negative phase" },
      ]
    : [],
};

const meta = {
  title: "DS-O01/Viewport",
  component: Viewport,
  args: { label: "Structure", scene: scene([atom(1)]), selectedIds: [], onSelect: () => {} },
} satisfies Meta<typeof Viewport>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneAtom: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("canvas")).not.toBeNull();
  },
};
export const TenThousandAtoms: Story = { args: { scene: many(10_000) } };
export const Decimated: Story = {
  args: { scene: many(40_000) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("10,000 of 40,000 shown")).toBeVisible();
  },
};
export const Orbital: Story = { args: { scene: orbital } };
export const WithoutWebgl: Story = { args: { hasWebgl2: () => false } };
