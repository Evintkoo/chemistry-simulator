import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { toQueueRows } from "../../features/jobs/model/viewModels.ts";
import { JobsView } from "./Jobs.tsx";

const none = () => {};

const meta: Meta = { title: "DS-P01/Jobs" };
export default meta;

export const Queue: StoryObj = { render: () => <JobsView rows={toQueueRows(fx.jobList)} queue={fx.capabilities.queue} search={{}} network={{ status: "live", lastConfirmedAt: 0 }} loadError={null} actionError={null}
  nextCursor={null} onSearch={none} onReload={none} onOpen={none} onCancel={none} onRetry={none} onResume={none} /> };
export const Empty: StoryObj = { render: () => <JobsView rows={[]} queue={fx.capabilities.queue} search={{}} network={{ status: "live", lastConfirmedAt: 0 }} loadError={null} actionError={null}
  nextCursor={null} onSearch={none} onReload={none} onOpen={none} onCancel={none} onRetry={none} onResume={none} /> };
export const Stale: StoryObj = { render: () => <JobsView rows={toQueueRows(fx.jobList)} queue={fx.capabilities.queue} search={{}} network={{ status: "stale", lastConfirmedAt: 0 }} loadError={null} actionError={null}
  nextCursor={null} onSearch={none} onReload={none} onOpen={none} onCancel={none} onRetry={none} onResume={none} /> };
