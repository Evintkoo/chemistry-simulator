import type { Meta, StoryObj } from "@storybook/react-vite";
import { AboutView } from "./About.tsx";
import { Docs } from "./Docs.tsx";
import { NotFound } from "./NotFound.tsx";

const meta: Meta = { title: "DS-P01/Docs", component: Docs };
export default meta;

export const Documentation: StoryObj = { render: () => <Docs /> };
export const Missing: StoryObj = { render: () => <NotFound /> };
export const AboutChecking: StoryObj = { render: () => <AboutView version="dev" commit="dev" health={null} error={null} lastConfirmedAt={null} /> };
