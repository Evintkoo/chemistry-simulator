import { createElement, lazy } from "react";
import type { Feature } from "../feature.ts";

const TrajectoryView = lazy(() => import("../pages/TrajectoryView.tsx").then((m) => ({ default: m.TrajectoryView })));

export default {
  views: (run) => (run.action === "md" || run.action === "mc")
    ? [{ id: "trajectory", label: "Trajectory", content: createElement(TrajectoryView, { key: run.id, run }) }]
    : [],
  parseRunExtras: (q) => ({
    ...(q.unwrap === true || q.unwrap === "true" ? { unwrap: true } : {}),
    ...(q.mode === "euclidean" || q.mode === "minimum_image" ? { mode: q.mode } : {}),
  }),
} satisfies Feature;
