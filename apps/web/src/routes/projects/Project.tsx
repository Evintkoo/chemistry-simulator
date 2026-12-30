import { useQueries, useQuery } from "@tanstack/react-query";
import type { JobListResponse, ProjectDetail, ProjectListProps } from "@bstudio/contracts";
import { Button, Link, ProjectList, ProjectTemplate, Spinner } from "@bstudio/ui";
import { keys, sendOnce, type ApiError } from "@bstudio/web-client";
import { useState } from "react";
import { ActionError } from "../../app/ActionError.tsx";
import { RouteEmpty, PageError } from "../../app/errors.tsx";
import { useApi, useCapabilities } from "../../app/providers.tsx";
import { useAction } from "../../app/useAction.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { toQueueRows } from "../../features/jobs/model/viewModels.ts";
import { projectIntents, projectQuery } from "../../features/projects/api/queries.ts";
import { actionWords, keyResults, whenWords, type KeyResult } from "../../features/projects/model/runWords.ts";
import { unwrap } from "../../app/query.ts";
import { RunCards } from "./RunCards.tsx";
import "./projects.css";

export type ProjectViewProps = Omit<ProjectListProps, "items"> & {
  readonly project: ProjectDetail;
  readonly jobs: JobListResponse | null;
  readonly onOlderRuns?: (() => void) | null;
  readonly hasEditionPages: boolean;
  readonly actionError: ApiError | null;
  readonly results?: ReadonlyMap<string, readonly KeyResult[]>;
  onReload(): void;
  onOpenRun(attemptId: string): void;
  onCancelRun(attemptId: string): void;
  onRetryRun(attemptId: string): void;
  onResumeRun(attemptId: string): void;
};

function Rows({ title, rows }: { readonly title: string; readonly rows: readonly { id: string; text: string; href?: string }[] }) {
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      {rows.length === 0 ? <p>None yet.</p> : (
        <ul>{rows.map((r) => <li key={r.id}>{r.href ? <Link href={r.href}>{r.text}</Link> : r.text}</li>)}</ul>
      )}
    </section>
  );
}

export function ProjectView(p: ProjectViewProps) {
  const { project } = p;
  const base = `/${project.edition}/projects/${project.id}`;
  return (
    <ProjectTemplate heading={project.name} actions={p.hasEditionPages ? (
      <nav aria-label="Project pages" className="ui-row">
        <a className="ui-btn" data-variant="secondary" href={`${base}/structure`}>Structure</a>
        <a className="ui-btn" data-variant="primary" href={`${base}/experiments/new`}>New experiment</a>
      </nav>
    ) : null}>
      <ActionError error={p.actionError} onReload={p.onReload} />
      <section aria-label="Runs" className="home-section">
        <h2>Runs</h2>
        {p.jobs === null ? <Spinner label="Loading" /> : null}
        {p.jobs?.items.length === 0 ? <RouteEmpty title="No runs yet" body="Choose New experiment to run this structure." /> : null}
        {p.jobs && p.jobs.items.length > 0 ? (
          <RunCards rows={toQueueRows(p.jobs)} results={p.results ?? new Map()} onOpen={p.onOpenRun} onCancel={p.onCancelRun}
            onRetry={p.onRetryRun} onResume={p.onResumeRun} />
        ) : null}
        {p.onOlderRuns ? <Button variant="secondary" onPress={p.onOlderRuns}>Show older runs</Button> : null}
      </section>
      <div className="project-parts">
        <Rows title="Structures" rows={project.structures.map((s) => ({ id: s.id, text: `${s.atomCount} atoms, ${whenWords(s.createdAt)}` }))} />
        <Rows title="Recipes" rows={project.recipes.map((r) => ({ id: r.id, text: `${actionWords(r.action)}, ${whenWords(r.createdAt)}` }))} />
        <Rows title="Studies" rows={project.studies.map((s) => ({ id: s.id, text: `${s.kind.replace("_", " ")}, ${whenWords(s.createdAt)}`, href: `/${project.edition}/studies/${s.id}` }))} />
      </div>
      <section aria-label="Manage project" className="home-section">
        <h2>Manage project</h2>
        <ProjectList items={[project]} retentionDays={p.retentionDays} onOpen={p.onOpen} onRename={p.onRename}
          onDuplicate={p.onDuplicate} onArchive={p.onArchive} onDelete={p.onDelete} onRestore={p.onRestore} />
      </section>
    </ProjectTemplate>
  );
}

type Props = { readonly projectId: string; readonly hasEditionPages: boolean; onNavigate(to: string): void };

export function ProjectRoute({ projectId, hasEditionPages, onNavigate }: Props) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const [intents] = useState(() => new Map<string, string>());
  const project = useQuery(projectQuery(api, projectId));
  const jobs = useRunPages(api, { projectId });
  // The key numbers of the newest finished runs.
  const finished = (jobs.jobs?.items ?? []).map((j) => j.attempt).filter((a) => a.state === "succeeded").slice(0, 8);
  const manifests = useQueries({
    queries: finished.map((a) => ({
      queryKey: keys.item(a.edition, "keyResults", a.id, 0),
      queryFn: ({ signal }: { signal: AbortSignal }) => unwrap(api.listArtifacts(a.id, { signal })),
      staleTime: Infinity,
    })),
  });
  const results = new Map(finished.map((a, i) => [a.id, keyResults(manifests[i]?.data?.manifest ?? null)]));
  const error = (project.error ?? capabilities.error) as ApiError | null;
  if (error) return <PageError heading="Project" error={error} onRetry={action.reload} />;
  if (!project.data || !capabilities.data) return <Spinner label="Loading" />;
  const detail = project.data;
  return (
    <ProjectView project={detail} jobs={jobs.jobs} results={results} onOlderRuns={jobs.older} hasEditionPages={hasEditionPages}
      retentionDays={capabilities.data.retentionDays} actionError={action.error} onReload={action.reload}
      onOpen={() => onNavigate(`/${detail.edition}/projects/${detail.id}`)}
      {...projectIntents(api, action, [detail])}
      onDelete={(id) => void action.run(() => api.deleteProject(id), () => onNavigate("/"))}
      onOpenRun={(aid) => onNavigate(`/${detail.edition}/runs/${aid}`)}
      onCancelRun={(aid) => void action.run(() => api.cancelAttempt(aid))}
      onRetryRun={(aid) => void action.run(() => sendOnce(intents, `retry:${aid}`, (idempotencyKey) => api.retryAttempt(aid, { idempotencyKey })))}
      onResumeRun={(aid) => void action.run(() => sendOnce(intents, `resume:${aid}`, (idempotencyKey) => api.resumeAttempt(aid, { idempotencyKey })))} />
  );
}
