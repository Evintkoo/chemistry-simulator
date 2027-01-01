import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CapabilitiesResponse, Edition, RunQueueProps } from "@bstudio/contracts";
import { NetworkStatus, Pagination, QueueTemplate, RunQueue, Select, Spinner, STATE_WORDS } from "@bstudio/ui";
import { sendOnce, type ApiError, type Connectivity } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import { RouteEmpty, RouteError } from "../../app/errors.tsx";
import { rerunLive } from "../../app/attemptActions.ts";
import { useApi, useCapabilities, useConnectivity } from "../../app/providers.tsx";
import { ATTEMPT_STATES, parseJobsSearch, type JobsSearch } from "../../app/search.ts";
import { useAction } from "../../app/useAction.ts";
import { jobsQuery } from "../../features/jobs/api/queries.ts";
import { toQueueRows } from "../../features/jobs/model/viewModels.ts";

export type JobsViewProps = Omit<RunQueueProps, "rows"> & {
  readonly rows: RunQueueProps["rows"] | null;
  readonly queue: CapabilitiesResponse["queue"] | null;
  readonly search: JobsSearch;
  readonly network: Connectivity;
  readonly loadError: ApiError | null;
  readonly actionError: ApiError | null;
  readonly nextCursor: string | null;
  onSearch(next: JobsSearch): void;
  onReload(): void;
  /** The switch between the two lists of My simulations. */
  readonly toolbar?: ReactNode;
};

export function JobsView(p: JobsViewProps) {
  // A filter change starts again at the first page.
  const filter = (key: "state" | "edition", value: string) =>
    p.onSearch(parseJobsSearch({ state: p.search.state, edition: p.search.edition, [key]: value }));
  return (
    <QueueTemplate heading="My simulations">
      {p.toolbar}
      <NetworkStatus status={p.network.status} lastConfirmedAt={p.network.lastConfirmedAt} />
      {p.queue ? <p>{p.queue.slots} {p.queue.slots === 1 ? "run" : "runs"} at a time. {p.queue.queued} waiting.</p> : null}
      <label htmlFor="jobs-state">State</label>
      <Select id="jobs-state" value={p.search.state ?? ""} onChange={(v) => filter("state", v)}
        options={[{ value: "", label: "All" }, ...ATTEMPT_STATES.map((s) => ({ value: s, label: STATE_WORDS[s] }))]} />
      <label htmlFor="jobs-edition">Kind</label>
      <Select id="jobs-edition" value={p.search.edition ?? ""} onChange={(v) => filter("edition", v)}
        options={[{ value: "", label: "Both" }, { value: "materials", label: "Box" }, { value: "quantum", label: "Molecule" }]} />
      <ActionError error={p.actionError} onReload={p.onReload} />
      {p.loadError ? <RouteError error={p.loadError} onRetry={p.onReload} /> : null}
      {p.rows === null && !p.loadError ? <Spinner label="Loading" /> : null}
      {p.rows?.length === 0 ? <RouteEmpty title="No runs" body="Runs you start appear here." /> : null}
      {p.rows && p.rows.length > 0 ? (
        <RunQueue rows={p.rows} onOpen={p.onOpen} onCancel={p.onCancel} onRetry={p.onRetry} onResume={p.onResume} />
      ) : null}
      <Pagination hasPrevious={p.search.cursor !== undefined} hasNext={p.nextCursor !== null}
        onPrevious={() => p.onSearch(parseJobsSearch({ state: p.search.state, edition: p.search.edition }))}
        // Pagination offers Next only where there is a next page.
        onNext={() => p.onSearch({ ...p.search, cursor: p.nextCursor! })} />
    </QueueTemplate>
  );
}

type Props = { readonly search: JobsSearch; readonly toolbar?: ReactNode; onSearch(next: JobsSearch): void; onNavigate(to: string): void };

export function JobsRoute({ search, toolbar, onSearch, onNavigate }: Props) {
  const api = useApi();
  const network = useConnectivity();
  const action = useAction();
  const capabilities = useCapabilities();
  const [intents] = useState(() => new Map<string, string>());
  const list = useQuery(jobsQuery(api, search));
  const watched = (aid: string) => {
    const job = list.data?.items.find((j) => j.attempt.id === aid);
    return job !== undefined && rerunLive(job.attempt);
  };
  const openRun = (aid: string, edition: Edition) => onNavigate(`/${edition}/runs/${aid}`);
  return (
    <JobsView rows={list.data ? toQueueRows(list.data) : null} queue={capabilities.data?.queue ?? null} search={search}
      network={network} toolbar={toolbar} loadError={list.error as ApiError | null} actionError={action.error}
      nextCursor={list.data?.nextCursor ?? null} onSearch={onSearch} onReload={action.reload}
      onOpen={(aid) => {
        // A row is opened from this list.
        openRun(aid, list.data!.items.find((j) => j.attempt.id === aid)!.attempt.edition);
      }}
      onCancel={(aid) => void action.run(() => api.cancelAttempt(aid))}
      onRetry={(aid) => void action.run(() => sendOnce(intents, `retry:${aid}`, (idempotencyKey) => api.retryAttempt(aid, { idempotencyKey, live: watched(aid) })))}
      onResume={(aid) => void action.run(() => sendOnce(intents, `resume:${aid}`, (idempotencyKey) => api.resumeAttempt(aid, { idempotencyKey, live: watched(aid) })))} />
  );
}
