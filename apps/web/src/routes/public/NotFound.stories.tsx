import type { Meta, StoryObj } from "@storybook/react-vite";
import { NotFound } from "./NotFound.tsx";

const meta: Meta = { title: "DS-P01/NotFound" };
export default meta;

export const Missing: StoryObj = { render: () => <NotFound /> };
