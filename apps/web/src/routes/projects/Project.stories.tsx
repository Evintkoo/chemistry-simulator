import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { ProjectView } from "./Project.tsx";

const none = () => {};
const list = { onOpen: none, onRename: none, onDuplicate: none, onArchive: none, onDelete: none, onRestore: none };

const meta: Meta = { title: "DS-P01/Project" };
export default meta;

export const Detail: StoryObj = { render: () => <ProjectView project={{ ...fx.projectDetail }} jobs={fx.jobList} hasEditionPages retentionDays={30} actionError={null}
  onReload={none} onOpenRun={none} onCancelRun={none} onRetryRun={none} onResumeRun={none} {...list} /> };
export const Conflict: StoryObj = { render: () => <ProjectView project={{ ...fx.projectDetail }} jobs={fx.jobList} hasEditionPages retentionDays={30} actionError={{ code: "conflict", status: 409, traceId: "tr", message: "changed", recoverable: false, issues: [] }}
  onReload={none} onOpenRun={none} onCancelRun={none} onRetryRun={none} onResumeRun={none} {...list} /> };
export const Deleted: StoryObj = { render: () => <ProjectView project={{ ...fx.projectDetail, deletedAt: "2026-12-30T00:00:00Z", purgeAt: "2027-01-29T00:00:00Z" }} jobs={fx.jobList} hasEditionPages retentionDays={30} actionError={null}
  onReload={none} onOpenRun={none} onCancelRun={none} onRetryRun={none} onResumeRun={none} {...list} /> };
