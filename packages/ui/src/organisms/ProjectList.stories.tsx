import type { Meta, StoryObj } from "@storybook/react-vite";
import { deletedProject, liveProject, noop } from "../testdata/organisms.ts";
import { ProjectList } from "./ProjectList.tsx";

const meta = {
  title: "DS-O05/ProjectList",
  component: ProjectList,
  args: { items: [liveProject, deletedProject], retentionDays: 30, onOpen: noop, onRename: noop, onDuplicate: noop, onArchive: noop, onDelete: noop, onRestore: noop },
} satisfies Meta<typeof ProjectList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Empty: Story = { args: { items: [] } };
