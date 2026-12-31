// The quantum edition as the app sees it (FR-14). Pages load only when they are shown.
import { createElement, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import type { EditionModule, Starter } from "../../app/editionRegistry.ts";
import { starterSummary, starterTitle, summary, title } from "./content.ts";
import { runLine } from "./model/naming.ts";
import { StudyButton } from "../../features/live/ui/StudyButton.tsx";

const Molecule = lazy(() => import("./pages/Molecule.tsx"));
const StudySheet = lazy(() => import("./pages/StudySheet.tsx").then((m) => ({ default: m.StudySheet })));
const RunSetup = lazy(() => import("./pages/RunSetup.tsx").then((m) => ({ default: m.RunSetup })));
const Designer = lazy(() => import("./pages/Designer.tsx"));
const ScfRun = lazy(() => import("./pages/ScfRun.tsx"));
const EnergyRun = lazy(() => import("./pages/EnergyRun.tsx"));
const FieldRun = lazy(() => import("./pages/FieldRun.tsx"));
const ScanStart = lazy(() => import("./pages/ScanStart.tsx"));
const Study = lazy(() => import("./pages/Study.tsx"));
const Replay = lazy(() => import("./pages/Replay.tsx"));
const Reference = lazy(() => import("./pages/Reference.tsx"));
const CompareContent = lazy(() => import("./pages/CompareContent.tsx"));

function show<P extends object>(page: ComponentType<P>, props: P): ReactNode {
  return createElement(Suspense, { fallback: createElement("p", { role: "status" }, "Loading") }, createElement(page, props));
}

export const h2Starter: Starter = {
  id: "h2",
  title: starterTitle,
  summary: starterSummary,
  async start(api) {
    const [{ starterFlow }, { perform, runFlow }] = await Promise.all([import("./model/starter.ts"), import("../../app/flow.ts")]);
    return runFlow((effect) => perform(api, null, effect), starterFlow);
  },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseRunExtras(q: Record<string, unknown>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  const number = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
  if (typeof q.field === "string" && UUID.test(q.field)) out.field = q.field;
  const iso = number(q.iso);
  if (Number.isFinite(iso) && iso > 0) out.iso = iso;
  for (const key of ["axis", "slice", "orbital"] as const) {
    const n = number(q[key]);
    if (Number.isSafeInteger(n) && n >= 0 && (key !== "axis" || n <= 2)) out[key] = n;
  }
  return out;
}

const quantum: EditionModule = {
  edition: "quantum",
  title,
  summary,
  navItems: () => [{ label: "Reference", to: "/quantum/reference" }],
  starters: [h2Starter],
  pages: {
    structure: (props) => show(Molecule, props),
    experiment: (props) => show(Designer, props),
    study: (props) => show(Study, props),
    reference: () => show(Reference, {}),
  },
  views(run, live) {
    const fields = { id: "fields", label: "Fields", content: show(FieldRun, { run }) };
    if (run.action === "field") return [fields];
    if (run.action !== "scf") return [];
    return [
      { id: "scf", label: "SCF", content: show(ScfRun, { run, live }) },
      { id: "energy", label: "Energy", content: show(EnergyRun, { run, live }) },
      fields,
      { id: "scan", label: "Bond scan", content: show(ScanStart, { run, live }) },
    ];
  },
  studySheet: (run, props) => (run.action === "scf"
    ? createElement(StudyButton, { key: run.id, asked: props.asked, children: show(StudySheet, { run, ...props }) }) : null),
  runLine: (config) => runLine(config as unknown as Parameters<typeof runLine>[0]),
  setup: (run, props) => (run.action === "scf" ? show(RunSetup, { key: run.id, run, ...props }) : null),
  replay: (run, props) => (run.action === "scf" || run.action === "field" ? show(Replay, { key: run.id, run, ...props }) : null),
  compareContent: (comparison, names) => show(CompareContent, { comparison, names }),
  parseRunExtras,
  parseCompareExtras: () => ({}),
};

export default quantum;
