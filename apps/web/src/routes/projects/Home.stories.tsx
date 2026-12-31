import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { EXAMPLES } from "../../features/projects/model/examples.ts";
import { HomeView, QUESTIONS, type HomeViewProps } from "./Home.tsx";

const none = () => {};
const base: HomeViewProps = {
  examples: EXAMPLES, questions: QUESTIONS, jobs: [], network: { status: "live", lastConfirmedAt: 0 }, now: 0, busy: false, actionError: null,
  onRun: none, onSetUp: none, onQuestion: none, onReload: none,
};

const meta: Meta = { title: "DS-P01/Home" };
export default meta;

export const FirstVisit: StoryObj = { render: () => <HomeView {...base} /> };
export const WithRuns: StoryObj = { render: () => <HomeView {...base} jobs={fx.jobList.items} /> };
export const Failed: StoryObj = { render: () => <HomeView {...base} failure={{ exampleId: "water", reason: "The disk is full." }} /> };
export const Offline: StoryObj = { render: () => <HomeView {...base} network={{ status: "offline", lastConfirmedAt: 0 }} /> };
