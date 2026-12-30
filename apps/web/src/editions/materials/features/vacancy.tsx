import { createElement, lazy } from "react";
import type { Feature } from "../feature.ts";

const VacancyPanel = lazy(() => import("../pages/VacancyPanel.tsx").then((m) => ({ default: m.VacancyPanel })));
const VacancyStudy = lazy(() => import("../pages/VacancyStudy.tsx").then((m) => ({ default: m.VacancyStudy })));
const RelaxView = lazy(() => import("../pages/RelaxView.tsx").then((m) => ({ default: m.RelaxView })));

export default {
  designerPanel: { order: 2, component: VacancyPanel },
  study: { kind: "vacancy", component: VacancyStudy },
  views: (run) => (run.action !== "relax" ? [] : [{
    id: "relaxation",
    label: "Relaxation",
    content: createElement(RelaxView, {
      attemptId: run.id, state: run.state,
      validity: run.state === "nonconverged" ? "nonconverged" : run.validity ?? "unavailable",
    }),
  }]),
} satisfies Feature;
