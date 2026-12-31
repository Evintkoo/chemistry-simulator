// The edition plug-in types. An edition joins the app by adding editions/<edition>/index.ts (FR-14).
import type { ComponentType, ReactNode } from "react";
import type { ArtifactListResponse, AttemptSnapshot, ComparisonResponse, Edition, RunTemplateProps } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import type { StageData } from "@bstudio/ui-science";
import type { Api, ApiError, Connectivity, LiveFrame, MetricsSample } from "@bstudio/web-client";
import type { StageParts } from "../features/live/ui/RunStage.tsx";

export type LiveRun = { series: readonly MetricsSample[]; warnings: readonly string[]; connectivity: Connectivity };
/** What the run page hands an edition's replay: the picture on the stage once the run has ended. */
export type ReplayProps = {
  /** Start playing at once: the run was over before anyone could watch it move. */
  readonly autoPlay: boolean;
  /** The last live picture, if this tab watched: shown while the stored frames are read. */
  readonly last: LiveFrame | null;
  show(parts: StageParts): ReactNode;
};
/** What the run page hands an edition's setup panel. */
export type StudyProps = {
  /** The address asked for a study: the sheet starts open. */
  readonly asked: boolean;
  onStarted(to: string): void;
};

export type SetupProps = {
  /** Shows a start not yet calculated on the stage; null shows the run again. */
  onPreview(data: StageData | null): void;
  onRun(attemptId: string): void;
};
export type Starter = { id: string; title: string; summary: string; start(api: Api): Promise<Result<{ to: string }, ApiError>> };
export type EditionModule = {
  edition: Edition; title: string; summary: string;
  navItems(): readonly { label: string; to: string }[];
  starters: readonly Starter[];
  pages: {
    structure: ComponentType<{ projectId: string }>; experiment: ComponentType<{ projectId: string }>;
    study: ComponentType<{ studyId: string }>; reference: ComponentType;
  };
  views(run: AttemptSnapshot, live: LiveRun): RunTemplateProps["views"];
  /** The edition's part of a comparison; `names` label the runs in the order of the comparison. */
  compareContent(c: ComparisonResponse, names: readonly string[]): ReactNode;
  /** The replay of an ended run, or null for a run with no picture. */
  replay?(run: AttemptSnapshot, props: ReplayProps): ReactNode;
  /** The "Study" button of a run and its sheet, or null for a run no study starts from. */
  studySheet?(run: AttemptSnapshot, props: StudyProps): ReactNode;
  /** What a run calculated, in one line under its title, read from its config. */
  runLine?(config: ArtifactListResponse["config"]): string | null;
  /** The settings of a run, editable beside its stage, or null where they are not. */
  setup?(run: AttemptSnapshot, props: SetupProps): ReactNode;
  parseRunExtras(q: Record<string, unknown>): Record<string, string | number | boolean>;
  parseCompareExtras(q: Record<string, unknown>): Record<string, string | number | boolean>;
};

export function buildRegistry(found: Record<string, { default?: EditionModule }>): ReadonlyMap<Edition, EditionModule> {
  const registry = new Map<Edition, EditionModule>();
  for (const [path, file] of Object.entries(found)) {
    const directory = path.split("/").at(-2);
    if (directory !== "materials" && directory !== "quantum") throw new Error(`${path}: not an edition directory`);
    if (!file.default) throw new Error(`${path}: no default export`);
    if (file.default.edition !== directory) throw new Error(`${path}: exports edition "${file.default.edition}"`);
    registry.set(directory, file.default);
  }
  return registry;
}
