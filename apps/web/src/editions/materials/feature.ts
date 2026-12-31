// One workflow is one file under features/. The module is composed from whatever files exist.
import { createContext, createElement, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import type { AttemptSnapshot, Issue, RunTemplateProps, StudyKind, StudyResponse } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import { EmptyState, Spinner } from "@bstudio/ui";
import type { EditionModule, LiveRun, Starter } from "../../app/editionRegistry.ts";
import type { StudyKinds } from "./pages/Study.tsx";

export type DesignerPanelProps = { projectId: string; structureId: string | null; parameters: Result<Record<string, unknown>, readonly Issue[]>; seed: number };

export type Feature = {
  views?(run: AttemptSnapshot, live: LiveRun): RunTemplateProps["views"];
  parseRunExtras?: EditionModule["parseRunExtras"]; parseCompareExtras?: EditionModule["parseCompareExtras"];
  structurePage?: EditionModule["pages"]["structure"]; experimentPage?: EditionModule["pages"]["experiment"];
  designerPanel?: { order: number; component: ComponentType<DesignerPanelProps> };
  study?: { kind: StudyKind; component: ComponentType<{ study: StudyResponse }> };
  referencePage?: ComponentType; compareContent?: EditionModule["compareContent"]; starters?: readonly Starter[];
  replay?: EditionModule["replay"];
  setup?: EditionModule["setup"];
  studySheet?: EditionModule["studySheet"];
};

/** The panels the designer page shows below its form, in order. */
export const DesignerPanels = createContext<readonly ComponentType<DesignerPanelProps>[]>([]);

const Study = lazy(() => import("./pages/Study.tsx").then((m) => ({ default: m.Study })));

// Features register lazy components, so every slot gets its own Suspense boundary.
const pending = (node: ReactNode) => createElement(Suspense, { fallback: createElement(Spinner, { label: "Loading" }) }, node);
const empty = (what: string) => createElement(EmptyState, { title: "Not available", body: `This edition has no ${what}.` });
const slot = <P extends object>(component: ComponentType<P> | undefined, what: string): ComponentType<P> =>
  component ? (props: P) => pending(createElement(component, props)) : () => empty(what);

function unique(values: readonly string[], what: string): void {
  const twice = values.find((value, i) => values.indexOf(value) !== i);
  if (twice !== undefined) throw new Error(`duplicate ${what} "${twice}"`);
}

function merge<T extends object>(parts: readonly T[]): T {
  unique(parts.flatMap((part) => Object.keys(part)), "search parameter");
  return Object.assign({}, ...parts) as T;
}

export function composeFeatures(found: Record<string, { default: Feature }>): { module: EditionModule; missing: readonly string[] } {
  const features = Object.keys(found).sort().map((path) => found[path].default);

  function one<K extends keyof Feature>(key: K): Feature[K] {
    const holders = features.filter((f) => f[key] !== undefined);
    if (holders.length > 1) throw new Error(`duplicate ${key}`);
    return holders[0]?.[key];
  }

  const studies = features.flatMap((f) => (f.study ? [f.study] : []));
  unique(studies.map((s) => s.kind), "study kind");
  const kinds: StudyKinds = Object.fromEntries(studies.map((s) => [s.kind, slot(s.component, "study view")]));
  const panels = features.flatMap((f) => (f.designerPanel ? [f.designerPanel] : []))
    .sort((a, b) => a.order - b.order).map((p) => p.component);

  const structure = one("structurePage");
  const experiment = one("experimentPage");
  const reference = one("referencePage");
  const compare = one("compareContent");

  const missing = [
    ...(structure ? [] : ["structure"]),
    ...(experiment ? [] : ["experiment"]),
    ...(reference ? [] : ["reference"]),
    ...(compare ? [] : ["compare"]),
    ...(["sweep", "vacancy"] as const).filter((kind) => !kinds[kind]).map((kind) => `study:${kind}`),
  ];

  const Experiment = slot(experiment, "experiment designer");
  const module: EditionModule = {
    edition: "materials",
    title: "B-Mat",
    summary: "Lennard-Jones structures, dynamics, Monte Carlo and studies in reduced units.",
    navItems: () => [{ label: "Reference", to: "/materials/reference" }],
    starters: features.flatMap((f) => f.starters ?? []),
    pages: {
      structure: slot(structure, "structure editor"),
      experiment: (props) => createElement(DesignerPanels.Provider, { value: panels }, createElement(Experiment, props)),
      study: ({ studyId }) => pending(createElement(Study, { studyId, kinds })),
      reference: slot(reference, "reference page"),
    },
    views(run, live) {
      const views = features.flatMap((f) => f.views?.(run, live) ?? []);
      unique(views.map((v) => v.id), "view");
      return views.map((v) => ({ ...v, content: pending(v.content) }));
    },
    setup: (run, props) => features.map((f) => f.setup?.(run, props)).find((node) => node !== undefined && node !== null) ?? null,
    studySheet: (run, props) => features.map((f) => f.studySheet?.(run, props)).find((node) => node !== undefined && node !== null) ?? null,
    replay: (run, props) => {
      const found = features.map((f) => f.replay?.(run, props)).find((node) => node !== undefined && node !== null);
      return found === undefined ? null : pending(found);
    },
    compareContent: (comparison, names) => (compare ? pending(compare(comparison, names)) : empty("comparison view")),
    parseRunExtras: (q) => merge(features.map((f) => f.parseRunExtras?.(q) ?? {})),
    parseCompareExtras: (q) => merge(features.map((f) => f.parseCompareExtras?.(q) ?? {})),
  };
  return { module, missing };
}
