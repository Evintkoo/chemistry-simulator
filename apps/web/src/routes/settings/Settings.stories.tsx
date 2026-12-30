import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { SettingsView } from "./Settings.tsx";

const none = () => {};

const meta: Meta = { title: "DS-P01/Settings" };
export default meta;

export const Preferences: StoryObj = { render: () => <SettingsView preferences={fx.preferences} storage={fx.capabilities.storage} retentionDays={fx.capabilities.retentionDays} log={[]}
  jobs={fx.jobList} actionError={null} onPreferences={none} onDiagnostics={none} onDownloadLog={none} onReload={none} /> };
export const Conflict: StoryObj = { render: () => <SettingsView preferences={fx.preferences} storage={fx.capabilities.storage} retentionDays={fx.capabilities.retentionDays} log={[]}
  jobs={fx.jobList} actionError={{ code: "conflict", status: 409, traceId: "tr", message: "changed", recoverable: false, issues: [] }} onPreferences={none} onDiagnostics={none} onDownloadLog={none} onReload={none} /> };
