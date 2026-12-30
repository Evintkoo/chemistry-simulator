import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Edition, JobListResponse, ProjectListProps } from "@bstudio/contracts";
import { Button, Checkbox, HomeTemplate, NetworkStatus, Pagination, ProjectList, Select, Spinner } from "@bstudio/ui";
import { canSubmit, type ApiError, type Connectivity } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteEmpty, RouteError } from "../../app/errors.tsx";
import { useApi, useCapabilities, useConnectivity } from "../../app/providers.tsx";
import type { ProjectsSearch } from "../../app/search.ts";
import { useAction } from "../../app/useAction.ts";
import { keeping, perform, runFlow } from "../../app/flow.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { EXAMPLES, projectName, runLiveFlow, setUpFlow, type Example } from "../../features/projects/model/examples.ts";
import { ExampleGallery } from "./ExampleGallery.tsx";
import { RecentRuns } from "./RecentRuns.tsx";
import { LastRun } from "./LastRun.tsx";
import "./projects.css";
import { projectIntents, projectsQuery, useKeyResults } from "../../features/projects/api/queries.ts";
import { starterCards, toProjectRows, type StarterCard } from "../../features/projects/model/viewModels.ts";

export type HomeViewProps = Omit<ProjectListProps, "items"> & {
  readonly starters: readonly StarterCard[];
  readonly projects: ProjectListProps["items"] | null;
  readonly search: ProjectsSearch;
  readonly network: Connectivity;
  readonly loadError: ApiError | null;
  readonly actionError: ApiError | null;
  readonly nextCursor: string | null;
  /** An action is under way: nothing that creates may be pressed again. */
  readonly busy?: boolean;
  readonly examples?: readonly Example[];
  readonly recent?: JobListResponse["items"];
  readonly lastRuns?: ReadonlyMap<string, ReactNode>;
  onRun?(example: Example): void;
  onSetUp?(example: Example): void;
  onSearch(next: ProjectsSearch): void;
  onStart(card: StarterCard): void;
  onCreate(name: string, edition: Edition): void;
  onReload(): void;
};

export function HomeView(p: HomeViewProps) {
  const [name, setName] = useState("");
  const [edition, setEdition] = useState<Edition>("materials");
  const offline = canSubmit(p.network) ? null : "Server not reachable";
  const blocked = offline ? { disabled: true, disabledReason: offline } : { busy: p.busy === true };
  const filter = (change: Partial<ProjectsSearch>) => {
    const { cursor: _, ...rest } = { ...p.search, ...change };
    p.onSearch(rest);
  };
  // Only trouble is worth a sign.
  const behind = p.network.status === "stale" || p.network.status === "offline";
  // A card with "Set up" replaces the edition starter of the same example.
  const starters = p.starters.filter((c) => !p.examples?.some((e) => e.starterId === c.starter.id));
  return (
    <HomeTemplate heading="Examples and projects" actions={behind ? <NetworkStatus status={p.network.status} lastConfirmedAt={p.network.lastConfirmedAt} /> : null}>
      <p className="home-lead">Pick an example and watch it being calculated, atom by atom. No settings needed.</p>
      {offline !== null ? <p className="home-offline" role="alert">The server is not reachable. Start B-Studio on this computer; this page reconnects by itself.</p> : null}
      {p.examples && p.examples.length > 0 ? (
        <section className="home-section" aria-label="Examples">
          <ExampleGallery examples={p.examples} offline={offline} busy={p.busy === true} onRun={(e) => p.onRun?.(e)} onSetUp={(e) => p.onSetUp?.(e)} />
        </section>
      ) : null}
      {starters.length > 0 ? (
        <section className="home-templates" aria-label="Starters">
          <span>More starting points</span>
          {starters.map((card) => (
            <Button key={`${card.edition}/${card.starter.id}`} variant="secondary" size="sm" onPress={() => p.onStart(card)} {...blocked}>
              Start {card.starter.title}
            </Button>
          ))}
        </section>
      ) : null}
      {p.recent && p.recent.length > 0 ? (
        <section className="home-section" aria-label="Recent runs">
          <h2>Recent runs</h2>
          <RecentRuns jobs={p.recent} />
        </section>
      ) : null}
      <section className="home-section" aria-label="Projects">
        <h2>Your projects</h2>
        <div className="home-toolbar">
          <div>
            <label htmlFor="project-search" className="sr-only">Search</label>
            <input id="project-search" className="ui-input" type="text" placeholder="Search projects" value={p.search.q} onChange={(e) => filter({ q: e.target.value })} />
            <Checkbox id="project-archived" label="Archived" checked={p.search.archived} onChange={(archived) => filter({ archived })} />
            <Checkbox id="project-deleted" label="Deleted" checked={p.search.deleted} onChange={(deleted) => filter({ deleted })} />
          </div>
          <form onSubmit={(e) => e.preventDefault()}>
            <label htmlFor="project-name" className="sr-only">Name</label>
            <input id="project-name" className="ui-input" type="text" placeholder="New project name" value={name} onChange={(e) => setName(e.target.value)} />
            <label htmlFor="project-edition" className="sr-only">Edition</label>
            <Select id="project-edition" value={edition} onChange={(v) => setEdition(v as Edition)}
              options={[{ value: "materials", label: "Materials" }, { value: "quantum", label: "Quantum" }]} />
            <Button variant="secondary" type="submit" {...blocked} onPress={() => {
              if (name.trim() === "") return;
              p.onCreate(name.trim(), edition);
              setName("");
            }}>Create project</Button>
          </form>
        </div>
        <ActionError error={p.actionError} onReload={p.onReload} />
        {p.loadError ? <RouteError error={p.loadError} onRetry={p.onReload} /> : null}
        {p.projects === null && !p.loadError ? <Spinner label="Loading" /> : null}
        {p.projects?.length === 0 ? <RouteEmpty title="No projects" body="Run an example above, or create a project." /> : null}
        {p.projects && p.projects.length > 0 ? (
          <ProjectList menu summaries={p.lastRuns} items={p.projects} retentionDays={p.retentionDays} onOpen={p.onOpen} onRename={p.onRename}
            onDuplicate={p.onDuplicate} onArchive={p.onArchive} onDelete={p.onDelete} onRestore={p.onRestore} />
        ) : null}
        {p.search.cursor !== undefined || p.nextCursor !== null ? (
          <Pagination hasPrevious={p.search.cursor !== undefined} hasNext={p.nextCursor !== null} onPrevious={() => filter({})}
            onNext={() => { if (p.nextCursor !== null) p.onSearch({ ...p.search, cursor: p.nextCursor }); }} />
        ) : null}
      </section>
    </HomeTemplate>
  );
}

type Props = {
  readonly search: ProjectsSearch;
  readonly modules: ReadonlyMap<Edition, EditionModule>;
  onSearch(next: ProjectsSearch): void;
  onNavigate(to: string): void;
};

export function HomeRoute({ search, modules, onSearch, onNavigate }: Props) {
  const api = useApi();
  const network = useConnectivity();
  const action = useAction();
  const capabilities = useCapabilities();
  const list = useQuery(projectsQuery(api, search));
  const runs = useRunPages(api, {});
  // The delete dialog states the restore days, so the list waits for them.
  const rows = list.data && capabilities.data ? toProjectRows(list.data) : null;
  // The newest run of each listed project; jobs arrive newest first.
  const latest = (rows ?? []).flatMap((row) => runs.jobs?.items.find((j) => j.attempt.projectId === row.id)?.attempt ?? []);
  const results = useKeyResults(api, latest);
  const lastRuns = new Map(latest.map((a) => [a.projectId, <LastRun key={a.id} attempt={a} result={results.get(a.id)?.[0]} />]));
  return (
    <HomeView examples={EXAMPLES.filter((e) => modules.has(e.edition))} recent={runs.jobs?.items.slice(0, 5)}
      lastRuns={lastRuns}
      onRun={(example) => void action.run(() => {
        const key = crypto.randomUUID();
        return runFlow(keeping(key, (e) => perform(api, null, e)), runLiveFlow(example, projectName(example, new Date()), key));
      }, ({ to }) => onNavigate(to))}
      onSetUp={(example) => void action.run(
        () => runFlow((e) => perform(api, null, e), setUpFlow(example, projectName(example, new Date()))), ({ to }) => onNavigate(to))}
      starters={starterCards(modules)} projects={rows} retentionDays={capabilities.data?.retentionDays ?? 0}
      search={search} network={network} loadError={(list.error ?? capabilities.error) as ApiError | null}
      actionError={action.error} busy={action.busy} nextCursor={list.data?.nextCursor ?? null} onSearch={onSearch} onReload={action.reload}
      onStart={(card) => void action.run(() => card.starter.start(api), ({ to }) => onNavigate(to))}
      onCreate={(name, edition) => void action.run(() => api.createProject({ name, edition }),
        (project) => onNavigate(`/${project.edition}/projects/${project.id}`))}
      onOpen={(id) => {
        const row = rows?.find((r) => r.id === id);
        if (row) onNavigate(`/${row.edition}/projects/${id}`);
      }}
      {...projectIntents(api, action, rows ?? [])} />
  );
}
