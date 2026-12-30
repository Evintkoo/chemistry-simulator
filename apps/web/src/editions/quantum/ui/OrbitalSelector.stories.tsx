import type { Meta, StoryObj } from "@storybook/react-vite";
import { orbitals } from "../testdata/field.ts";
import { OrbitalSelector } from "./OrbitalSelector.tsx";

const meta = {
  title: "DS-DQ05/OrbitalSelector", component: OrbitalSelector, args: { orbitals, value: 1, onChange: () => {} },
} satisfies Meta<typeof OrbitalSelector>;

export default meta;

export const Default: StoryObj<typeof meta> = {};
