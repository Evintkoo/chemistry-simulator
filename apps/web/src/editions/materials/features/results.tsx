import { createElement, lazy } from "react";
import type { Feature } from "../feature.ts";

const ResultsView = lazy(() => import("../pages/ResultsView.tsx").then((m) => ({ default: m.ResultsView })));
const AnalysisRunView = lazy(() => import("../pages/ResultsView.tsx").then((m) => ({ default: m.AnalysisRunView })));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default {
  views(run) {
    if (run.action === "md" || run.action === "mc") {
      return [{ id: "results", label: "Results", content: createElement(ResultsView, { key: run.id, run }) }];
    }
    return run.action === "analyze"
      ? [{ id: "analysis", label: "Analysis", content: createElement(AnalysisRunView, { key: run.id, run }) }]
      : [];
  },
  parseRunExtras: (q) => Object.fromEntries(
    (["rdf", "msd"] as const).flatMap((key) => {
      const value = q[key];
      return typeof value === "string" && UUID.test(value) ? [[key, value]] : [];
    }),
  ),
} satisfies Feature;
