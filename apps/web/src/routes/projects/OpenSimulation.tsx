// A simulation's address is its workbench: the newest run, or the setup while it has none.
import { useEffect } from "react";
import type { Edition } from "@bstudio/contracts";
import { Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { PageError } from "../../app/errors.tsx";
import { useAction } from "../../app/useAction.ts";
import { useApi } from "../../app/providers.tsx";
import { useRunPages } from "../../features/jobs/api/queries.ts";

type Props = { readonly edition: Edition; readonly projectId: string; onReplace(to: string): void };

export function OpenSimulation({ edition, projectId, onReplace }: Props) {
  const api = useApi();
  const action = useAction();
  const { jobs, older, reading, error } = useRunPages(api, { projectId });
  // Runs come in the order their jobs were made, and a rerun does not follow it: every page is read.
  useEffect(() => {
    if (older && !reading) older();
  }, [older, reading]);
  const target =
    jobs && !older
      ? jobs.items.reduce<string | null>((best, j) => (best === null || j.attempt.createdAt > best ? j.attempt.createdAt : best), null)
      : undefined;
  const newest = jobs?.items.find((j) => j.attempt.createdAt === target)?.attempt.id;
  const to =
    target === undefined ? null : newest ? `/${edition}/runs/${newest}` : `/${edition}/projects/${projectId}/experiments/new`;
  useEffect(() => {
    if (to !== null) onReplace(to);
  }, [to, onReplace]);
  if (error) return <PageError heading="Simulation" error={error as ApiError} onRetry={action.reload} />;
  return <Spinner label="Opening" />;
}
