// The records of one simulation: its runs, and everything it was made from.
import { useQuery } from "@tanstack/react-query";
import type { JobListResponse, ProjectDetail } from "@bstudio/contracts";
import { Button, Link, Menu, ProjectTemplate, Sheet, Spinner } from "@bstudio/ui";
import { sendOnce, type ApiError } from "@bstudio/web-client";
import { useState } from "react";
import { ActionError } from "../../app/ActionError.tsx";
import { RouteEmpty, PageError } from "../../app/errors.tsx";
import { rerunLive } from "../../app/attemptActions.ts";
import { useApi, useCapabilities } from "../../app/providers.tsx";
import { useAction } from "../../app/useAction.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { toQueueRows } from "../../features/jobs/model/viewModels.ts";
import { projectIntents, projectQuery, useKeyResults } from "../../features/projects/api/queries.ts";
import { actionWords, whenWords, type KeyResult } from "../../features/projects/model/runWords.ts";
import { RunCards } from "./RunCards.tsx";
import "./projects.css";

export type ProjectViewProps = {
  readonly project: ProjectDetail;
  readonly retentionDays: number;
  readonly jobs: JobListResponse | null;
  readonly onOlderRuns?: (() => void) | null;
  readonly hasEditionPages: boolean;
  readonly actionError: ApiError | null;
  readonly results?: ReadonlyMap<string, readonly KeyResult[]>;
  /** The page was opened for the records. */
  readonly showHistory?: boolean;
  onReload(): void;
  onRename(id: string, name: string): void;
  onDuplicate(id: string): void;
  onArchive(id: string, archived: boolean): void;
  onDelete(id: string): void;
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
  const atoms = project.edition === "materials" ? "Atoms" : "Molecule";
  const [history, setHistory] = useState(p.showHistory === true);
  const [name, setName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const archived = project.archivedAt !== null;
  return (
    <ProjectTemplate heading={project.name} actions={(
      <nav aria-label="Simulation pages" className="ui-row">
        {p.hasEditionPages && <a className="ui-btn" data-variant="secondary" href={`${base}/structure`}>{atoms}</a>}
        {p.hasEditionPages && <a className="ui-btn" data-variant="primary" href={`${base}/experiments/new`}>Set up a run</a>}
        <Menu label={`Actions for ${project.name}`} items={[
          { id: "rename", label: "Rename", onSelect: () => setName(project.name) },
          { id: "duplicate", label: "Duplicate", onSelect: () => p.onDuplicate(project.id) },
          { id: "archive", label: archived ? "Unarchive" : "Archive", onSelect: () => p.onArchive(project.id, !archived) },
          { id: "history", label: history ? "Hide history" : "History", onSelect: () => setHistory(!history) },
          { id: "delete", label: "Delete", danger: true, onSelect: () => setDeleting(true) },
        ]} />
      </nav>
    )}>
      <ActionError error={p.actionError} onReload={p.onReload} />
      <section aria-label="Runs" className="home-section">
        <h2>Runs</h2>
        {p.jobs === null ? <Spinner label="Loading" /> : null}
        {p.jobs?.items.length === 0 ? <RouteEmpty title="Not run yet" body="Choose Set up a run to calculate it." /> : null}
        {p.jobs && p.jobs.items.length > 0 ? (
          <RunCards rows={toQueueRows(p.jobs)} results={p.results ?? new Map()} onOpen={p.onOpenRun} onCancel={p.onCancelRun}
            onRetry={p.onRetryRun} onResume={p.onResumeRun} />
        ) : null}
        {p.onOlderRuns ? <Button variant="secondary" onPress={p.onOlderRuns}>Show older runs</Button> : null}
      </section>
      {history && (
        <div className="project-parts" aria-label="History" role="group">
          <Rows title={atoms} rows={project.structures.map((s) => ({ id: s.id, text: `${s.atomCount} atoms, ${whenWords(s.createdAt)}` }))} />
          <Rows title="Setups" rows={project.recipes.map((r) => ({ id: r.id, text: `${actionWords(r.action)}, ${whenWords(r.createdAt)}` }))} />
          <Rows title="Records" rows={(p.jobs?.items ?? []).map(({ attempt: a }) => ({
            id: a.id, text: `Record of the run of ${whenWords(a.createdAt)}`, href: `/${project.edition}/runs/${a.id}?view=provenance`,
          }))} />
          <Rows title="Studies" rows={project.studies.map((s) => ({ id: s.id, text: `${s.kind[0]?.toUpperCase()}${s.kind.slice(1).replace("_", " ")} study, ${whenWords(s.createdAt)}`, href: `/${project.edition}/studies/${s.id}` }))} />
        </div>
      )}
      <Sheet open={name !== null} side="center" title="Rename" onClose={() => setName(null)}>
        <form className="ui-row" onSubmit={(e) => {
          e.preventDefault();
          if (name?.trim()) {
            p.onRename(project.id, name.trim());
            setName(null);
          }
        }}>
          <input className="ui-input" aria-label="Simulation name" autoFocus value={name ?? ""} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="ui-btn" data-variant="primary">Save</button>
        </form>
      </Sheet>
      <Sheet open={deleting} side="center" title={`Delete ${project.name}?`} onClose={() => setDeleting(false)}
        footer={<button type="button" className="ui-btn" data-variant="danger" onClick={() => {
          setDeleting(false);
          p.onDelete(project.id);
        }}>Delete</button>}>
        <p>It can be restored for {p.retentionDays} days.</p>
      </Sheet>
    </ProjectTemplate>
  );
}

type Props = { readonly projectId: string; readonly hasEditionPages: boolean; readonly showHistory?: boolean; onNavigate(to: string): void };

export function ProjectRoute({ projectId, hasEditionPages, showHistory, onNavigate }: Props) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const [intents] = useState(() => new Map<string, string>());
  const project = useQuery(projectQuery(api, projectId));
  const jobs = useRunPages(api, { projectId });
  const results = useKeyResults(api, (jobs.jobs?.items ?? []).map((j) => j.attempt));
  const error = (project.error ?? capabilities.error) as ApiError | null;
  if (error) return <PageError heading="Simulation" error={error} onRetry={action.reload} />;
  if (!project.data || !capabilities.data) return <Spinner label="Loading" />;
  const detail = project.data;
  const watched = (aid: string) => {
    const job = jobs.jobs?.items.find((j) => j.attempt.id === aid);
    return job !== undefined && rerunLive(job.attempt);
  };
  const { onRename, onDuplicate, onArchive } = projectIntents(api, action, [detail]);
  return (
    <ProjectView project={detail} jobs={jobs.jobs} results={results} onOlderRuns={jobs.older} hasEditionPages={hasEditionPages} showHistory={showHistory}
      retentionDays={capabilities.data.retentionDays} actionError={action.error} onReload={action.reload}
      onRename={onRename} onDuplicate={onDuplicate} onArchive={onArchive}
      onDelete={(id) => void action.run(() => api.deleteProject(id), () => onNavigate("/simulations"), { leaving: true })}
      onOpenRun={(aid) => onNavigate(`/${detail.edition}/runs/${aid}`)}
      onCancelRun={(aid) => void action.run(() => api.cancelAttempt(aid))}
      onRetryRun={(aid) => void action.run(() => sendOnce(intents, `retry:${aid}`, (idempotencyKey) => api.retryAttempt(aid, { idempotencyKey, live: watched(aid) })))}
      onResumeRun={(aid) => void action.run(() => sendOnce(intents, `resume:${aid}`, (idempotencyKey) => api.resumeAttempt(aid, { idempotencyKey, live: watched(aid) })))} />
  );
}
