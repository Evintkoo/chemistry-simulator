// What both study pages share: the point list of a study and retry for the points that did not succeed.
import { useState } from "react";
import type { AttemptState, ScientificStudyPanelProps, StudyResponse } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { sendOnce, type Api } from "@bstudio/web-client";
import type { Action } from "../../../app/useAction.ts";

/** `starting`: the runs only start at the temperature (molecular dynamics); Monte Carlo holds it. */
export function pointLabel(label: Record<string, number>, starting = false): string {
  if (label.vacancy !== undefined) return label.vacancy === 0 ? "Pristine" : "Vacancy";
  return `${starting ? "starts at T" : "T"} ${label.temperature}, density ${label.density}, seed ${label.seed}`;
}

export function useStudyPanel(api: Api, action: Action, study: StudyResponse,
  head: { title: string; statisticNote?: string; excluded: number }): ScientificStudyPanelProps {
  const [filter, setFilter] = useState<AttemptState | "all">("all");
  const [intents] = useState(() => new Map<string, string>());
  return {
    ...head,
    filter,
    // The panel offers Retry on every unsuccessful point, so it is shown only once none is still running.
    canRetry: study.points.every((p) => isTerminal(p.attempt.state)),
    points: study.points.map((p) => ({
      index: p.index, label: pointLabel(p.label, p.attempt.action === "md"), state: p.attempt.state, validity: p.attempt.validity,
      href: `/materials/runs/${p.attempt.id}`,
    })),
    onFilter: setFilter,
    onRetry: (index) => {
      // Retry is offered on the listed points only.
      const point = study.points.find((p) => p.index === index)!;
      const aid = point.attempt.id;
      void action.run(() => sendOnce(intents, `retry:${aid}`, (idempotencyKey) => api.retryAttempt(aid, { idempotencyKey })));
    },
  };
}
