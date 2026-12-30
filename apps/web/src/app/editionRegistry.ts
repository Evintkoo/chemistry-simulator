// The edition plug-in types. An edition joins the app by adding editions/<edition>/index.ts (FR-14).
import type { ComponentType, ReactNode } from "react";
import type { AttemptSnapshot, ComparisonResponse, Edition, RunTemplateProps } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import type { Api, ApiError, Connectivity, MetricsSample } from "@bstudio/web-client";

export type LiveRun = { series: readonly MetricsSample[]; warnings: readonly string[]; connectivity: Connectivity };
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
  compareContent(c: ComparisonResponse): ReactNode;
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
