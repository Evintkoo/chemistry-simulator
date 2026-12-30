import type { Meta, StoryObj } from "@storybook/react-vite";
import { IsovalueField } from "./IsovalueField.tsx";

const meta = {
  title: "DS-DQ05/IsovalueField", component: IsovalueField, args: { value: 0.02, unit: "bohr^-3", onChange: () => {} },
} satisfies Meta<typeof IsovalueField>;

export default meta;

export const Density: StoryObj<typeof meta> = {};
export const Orbital: StoryObj<typeof meta> = { args: { value: 0.05, unit: "bohr^-3/2" } };
