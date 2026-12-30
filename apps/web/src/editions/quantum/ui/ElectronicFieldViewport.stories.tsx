import type { Meta, StoryObj } from "@storybook/react-vite";
import { isosurface, signedLobes } from "@bstudio/ui-science";
import { atomsOf } from "../model/fieldPage.ts";
import { surfaceState } from "../model/meshes.ts";
import { density, orbital } from "../testdata/field.ts";
import { ElectronicFieldViewport } from "./ElectronicFieldViewport.tsx";

const shell = isosurface(density.values, density.grid, 0.05);
const lobes = signedLobes(orbital.values, orbital.grid, 0.05);
if (!shell.ok || !lobes.ok) throw new Error("the story field has no surface");

const meta = {
  title: "DS-DQ06/ElectronicFieldViewport",
  component: ElectronicFieldViewport,
  args: {
    atoms: atomsOf(density.nuclei), surfaces: surfaceState({ kind: "density", mesh: shell.value }, false, "light"), field: density.values,
    grid: density.grid, units: density.units, signed: false, validity: "accepted", axis: 2, slice: 4, theme: "light",
    onAxis: () => {}, onSlice: () => {}, onFigure: () => {},
  },
} satisfies Meta<typeof ElectronicFieldViewport>;

export default meta;

export const Density: StoryObj<typeof meta> = {};
export const Lobes: StoryObj<typeof meta> = {
  args: { surfaces: surfaceState({ kind: "lobes", ...lobes.value }, false, "light"), field: orbital.values, units: orbital.units, signed: true },
};
export const Slices: StoryObj<typeof meta> = { args: { axis: 0 } };
export const Refused: StoryObj<typeof meta> = { args: { surfaces: { kind: "error", code: "too_large", message: "This surface has too many triangles." } } };
export const Unconverged: StoryObj<typeof meta> = { args: { validity: "nonconverged" } };
