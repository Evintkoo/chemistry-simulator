import { createElement, lazy, Suspense } from "react";
import { StudyButton } from "../../../features/live/ui/StudyButton.tsx";
import type { Feature } from "../feature.ts";

const StudySheet = lazy(() => import("../pages/StudySheet.tsx").then((m) => ({ default: m.StudySheet })));

export default {
  studySheet: (run, props) => (["md", "mc", "relax"].includes(run.action)
    ? createElement(StudyButton, { key: run.id, asked: props.asked, children: createElement(Suspense,
      { fallback: createElement("p", { role: "status" }, "Loading") }, createElement(StudySheet, { run, ...props })) })
    : null),
} satisfies Feature;
