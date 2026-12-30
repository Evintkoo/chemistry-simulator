import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { HomeView } from "./Home.tsx";

const none = () => {};
const list = { onOpen: none, onRename: none, onDuplicate: none, onArchive: none, onDelete: none, onRestore: none };

const meta: Meta = { title: "DS-P01/Home" };
export default meta;

export const Projects: StoryObj = { render: () => <HomeView starters={[]} projects={fx.projectList.items} retentionDays={30} search={{ q: "", archived: false, deleted: false }}
  network={{ status: "live", lastConfirmedAt: 0 }} loadError={null} actionError={null} nextCursor={null} onSearch={none} onStart={none} onCreate={none} onReload={none} {...list} /> };
export const Empty: StoryObj = { render: () => <HomeView starters={[]} projects={[]} retentionDays={30} search={{ q: "", archived: false, deleted: false }}
  network={{ status: "live", lastConfirmedAt: 0 }} loadError={null} actionError={null} nextCursor={null} onSearch={none} onStart={none} onCreate={none} onReload={none} {...list} /> };
export const Conflict: StoryObj = { render: () => <HomeView starters={[]} projects={fx.projectList.items} retentionDays={30} search={{ q: "", archived: false, deleted: false }}
  network={{ status: "live", lastConfirmedAt: 0 }} loadError={null} actionError={{ code: "conflict", status: 409, traceId: "tr", message: "changed", recoverable: false, issues: [] }} nextCursor={null} onSearch={none} onStart={none} onCreate={none} onReload={none} {...list} /> };
export const Offline: StoryObj = { render: () => <HomeView starters={[]} projects={fx.projectList.items} retentionDays={30} search={{ q: "", archived: false, deleted: false }}
  network={{ status: "offline", lastConfirmedAt: 0 }} loadError={null} actionError={null} nextCursor={null} onSearch={none} onStart={none} onCreate={none} onReload={none} {...list} /> };
