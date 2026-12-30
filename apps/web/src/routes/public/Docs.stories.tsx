import type { Meta, StoryObj } from "@storybook/react-vite";
import { Docs } from "./Docs.tsx";

const meta: Meta = { title: "DS-P01/Docs" };
export default meta;

export const Documentation: StoryObj = { render: () => <Docs /> };
