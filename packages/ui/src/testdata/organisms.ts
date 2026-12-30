/** Sample view models shared by organism tests and stories. */
import type {
  ComparePanelProps,
  ExecutionMonitorProps,
  ProjectSummary,
  ReferencePanelProps,
  RunQueueProps,
  ScientificStudyPanelProps,
} from "@bstudio/contracts";

export const noop = (): void => {};

export const liveProject: ProjectSummary = {
  id: "p1", edition: "materials", name: "Argon melt", rowVersion: 1,
  createdAt: "2026-12-30T00:00:00Z", archivedAt: null, deletedAt: null, purgeAt: null,
};
export const deletedProject: ProjectSummary = {
  ...liveProject, id: "p2", name: "Old cell", deletedAt: "2026-12-30T00:00:00Z", purgeAt: "2027-01-29T00:00:00Z",
};

export const queueRow: RunQueueProps["rows"][number] = {
  attemptId: "a1", projectName: "Argon melt", edition: "materials", action: "md", state: "running",
  progress: 0.25, createdAt: "2026-12-30T00:00:00Z", canCancel: true, canRetry: true, canResume: true,
};

export const monitor: ExecutionMonitorProps = {
  state: "running", phase: "sampling", progress: null,
  lastMetrics: [{ label: "Temperature", value: 0.72, unit: "1" }],
  events: [{ seq: 2, text: "Sampling" }, { seq: 1, text: "Equilibrating" }, { seq: 2, text: "Sampling" }],
  network: { status: "live", lastConfirmedAt: 0 },
  canCancel: true, canRetry: false, canResume: false, denyReason: null,
  onCancel: noop, onRetry: noop, onResume: noop,
};

export const compare: ComparePanelProps = {
  candidates: [
    { id: "a1", label: "Run 1", validity: "accepted", selected: true },
    { id: "a2", label: "Run 2", validity: "partial", selected: true },
  ],
  incompatible: [], onToggle: noop, onCompare: noop,
};

const entry = {
  gate: "A04", datasetVersion: "1", measured: 0.002, tolerance: 0.001, status: "fail" as const,
  inputSha256: "9f86d081", engineDigest: "e1", citation: "NIST SRSW", current: true,
};
export const references: ReferencePanelProps["entries"] = [
  entry,
  { ...entry, gate: "A05", measured: null, status: "not_run" },
  { ...entry, gate: "A06", status: "pass", current: false },
];

export const study: ScientificStudyPanelProps = {
  title: "Temperature sweep", excluded: 1, filter: "all", canRetry: true,
  points: [
    { index: 0, label: "T = 0.7", state: "succeeded", validity: "accepted", href: "#0" },
    { index: 1, label: "T = 0.9", state: "failed", validity: null, href: "#1" },
  ],
  onFilter: noop, onRetry: noop,
};
