import { createElement, lazy, Suspense } from "react";
import type { Feature } from "../feature.ts";

const RunSetup = lazy(() => import("../pages/RunSetup.tsx").then((m) => ({ default: m.RunSetup })));

export default {
  setup: (run, props) => (run.action === "md" || run.action === "mc" || run.action === "relax"
    ? createElement(Suspense, { key: run.id, fallback: null }, createElement(RunSetup, { run, ...props })) : null),
} satisfies Feature;
