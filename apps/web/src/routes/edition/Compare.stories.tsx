import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fx from "../../../../../tests/web/fixtures.ts";
import { CompareView } from "./Compare.tsx";

const none = () => {};

const meta: Meta = { title: "DS-P01/Compare" };
export default meta;

export const Result: StoryObj = { render: () => <CompareView candidates={[{ id: fx.attemptSucceeded.id, label: "Run A", validity: "accepted", selected: true }, { id: fx.attemptRunning.id, label: "Run B", validity: "partial", selected: true }]} result={fx.comparison} error={null} extra={null} onToggle={none} onCompare={none} /> };
export const Incompatible: StoryObj = { render: () => <CompareView candidates={[{ id: fx.attemptSucceeded.id, label: "Run A", validity: "accepted", selected: true }, { id: fx.attemptRunning.id, label: "Run B", validity: "partial", selected: true }]} result={null} error={{ code: fx.problemComparison.code, status: fx.problemComparison.status, traceId: fx.problemComparison.traceId,
  message: fx.problemComparison.detail, recoverable: false, issues: fx.problemComparison.issues }} extra={null} onToggle={none} onCompare={none} /> };
