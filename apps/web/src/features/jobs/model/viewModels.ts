import type { JobListResponse, RunQueueProps } from "@bstudio/contracts";
import { allowedActions, canResume } from "../../../app/attemptActions.ts";

export function progressFraction(p: { step: number; total: number | null } | null): number | null {
  return p?.total ? p.step / p.total : null;
}

export function toQueueRows(p: JobListResponse): RunQueueProps["rows"] {
  return p.items.map(({ attempt: a }) => {
    const allowed = allowedActions(a.state);
    return {
      attemptId: a.id, projectName: a.projectName, edition: a.edition, action: a.action, state: a.state,
      progress: progressFraction(a.progress), createdAt: a.createdAt,
      canCancel: allowed.cancel, canRetry: allowed.retry, canResume: canResume(a),
    };
  });
}
