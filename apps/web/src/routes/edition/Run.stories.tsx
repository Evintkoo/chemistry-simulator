import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { RunView } from "./Run.tsx";

const none = () => {};

const meta: Meta = { title: "DS-P01/Run" };
export default meta;

export const Succeeded: StoryObj = { render: () => <RunView stream={{ snapshot: fx.attemptSucceeded, series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: 0 } }} artifacts={fx.artifactListMd}
  artifactHref={(id) => `/api/v1/artifacts/${id}/data`} extraViews={[]} view="status" actionError={null}
  exportState={{ status: "idle", sha256: null, href: null, error: null }} onView={none} onCancel={none} onRetry={none}
  onResume={none} onExport={none} onReload={none} /> };
export const Partial: StoryObj = { render: () => <RunView stream={{ snapshot: { ...fx.attemptSucceeded, validity: "partial" }, series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: 0 } }} artifacts={fx.artifactListMd}
  artifactHref={(id) => `/api/v1/artifacts/${id}/data`} extraViews={[]} view="status" actionError={null}
  exportState={{ status: "idle", sha256: null, href: null, error: null }} onView={none} onCancel={none} onRetry={none}
  onResume={none} onExport={none} onReload={none} /> };
export const Nonconverged: StoryObj = { render: () => <RunView stream={{ snapshot: fx.attemptNonconverged, series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: 0 } }} artifacts={fx.artifactListRelax}
  artifactHref={(id) => `/api/v1/artifacts/${id}/data`} extraViews={[]} view="status" actionError={null}
  exportState={{ status: "idle", sha256: null, href: null, error: null }} onView={none} onCancel={none} onRetry={none}
  onResume={none} onExport={none} onReload={none} /> };
export const Stale: StoryObj = { render: () => <RunView stream={{ snapshot: fx.attemptRunning, series: [], warnings: [], connectivity: { status: "stale", lastConfirmedAt: 0 } }} artifacts={null}
  artifactHref={(id) => `/api/v1/artifacts/${id}/data`} extraViews={[]} view="status" actionError={null}
  exportState={{ status: "idle", sha256: null, href: null, error: null }} onView={none} onCancel={none} onRetry={none}
  onResume={none} onExport={none} onReload={none} /> };
