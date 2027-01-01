import type { Meta, StoryObj } from "@storybook/react-vite";
import { starterMc, starterNve } from "../model/templates.ts";
import { BoxSetup } from "./BoxSetup.tsx";

const meta = {
  title: "DS-DM03/BoxSetup",
  component: BoxSetup,
  args: {
    setup: { raw: starterNve, atoms: 256, density: "0.8", hand: false }, was: {}, problems: {}, primary: "again", secondary: null,
    busy: false, blocked: null, note: "About 10 s to preview.", estimate: null, atomsHref: "#atoms", preview: null, running: false,
    onChange: () => {}, onUndo: () => {}, onAct: () => {},
  },
} satisfies Meta<typeof BoxSetup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unchanged: Story = {};
export const Changed: Story = {
  args: { was: { temperature: "1.2" }, primary: "changes", secondary: "keep", preview: { shown: false, onToggle: () => {} } },
};
export const Invalid: Story = {
  args: { problems: { density: "Give a density above 0.", "": "The box is too small for the cutoff." }, blocked: "Fix the settings marked above" },
};
export const EditedByHand: Story = { args: { setup: { raw: starterMc, atoms: 108, density: "0.8", hand: true }, running: true, primary: "stop" } };
