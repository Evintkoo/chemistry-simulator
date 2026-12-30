import { lazy } from "react";
import type { Feature } from "../feature.ts";

const SweepPanel = lazy(() => import("../pages/SweepPanel.tsx").then((m) => ({ default: m.SweepPanel })));
const SweepStudy = lazy(() => import("../pages/SweepStudy.tsx").then((m) => ({ default: m.SweepStudy })));

export default {
  designerPanel: { order: 1, component: SweepPanel },
  study: { kind: "sweep", component: SweepStudy },
} satisfies Feature;
