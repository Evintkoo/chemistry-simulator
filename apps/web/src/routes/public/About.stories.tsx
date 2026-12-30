import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { AboutView } from "./About.tsx";

const meta: Meta = { title: "DS-P01/About" };
export default meta;

export const Checking: StoryObj = { render: () => <AboutView version="dev" commit="dev" health={null} error={null} lastConfirmedAt={null} /> };
export const FailedCheck: StoryObj = { render: () => <AboutView version="dev" commit="dev" health={fx.health} error={null} lastConfirmedAt={0} /> };
export const Stale: StoryObj = { render: () => <AboutView version="dev" commit="dev" health={fx.health} lastConfirmedAt={0}
  error={{ code: "network", status: null, traceId: null, message: "network error", recoverable: true, issues: [] }} /> };
