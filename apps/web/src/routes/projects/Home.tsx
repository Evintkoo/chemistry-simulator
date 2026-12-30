import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Edition, ProjectListProps } from "@bstudio/contracts";
import { Button, Checkbox, HomeTemplate, Input, NetworkStatus, Pagination, ProjectList, Select, Spinner } from "@bstudio/ui";
import { canSubmit, type ApiError, type Connectivity } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteEmpty, RouteError } from "../../app/errors.tsx";
import { useApi, useCapabilities, useConnectivity } from "../../app/providers.tsx";
import type { ProjectsSearch } from "../../app/search.ts";
import { useAction } from "../../app/useAction.ts";
import { projectIntents, projectsQuery } from "../../features/projects/api/queries.ts";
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
  return (
    <HomeTemplate heading="Projects">
      <NetworkStatus status={p.network.status} lastConfirmedAt={p.network.lastConfirmedAt} />
      {p.starters.length > 0 ? (
        <section aria-label="Starters">
          <h2>Start from an example</h2>
          <ul>
            {p.starters.map((card) => (
              <li key={`${card.edition}/${card.starter.id}`}>
                <h3>{card.starter.title}</h3>
                <p>{card.starter.summary}</p>
                <Button variant="secondary" onPress={() => p.onStart(card)} {...blocked}>Start {card.starter.title}</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label="New project">
        <h2>New project</h2>
        <label htmlFor="project-name">Name</label>
        <Input id="project-name" value={name} onChange={setName} />
        <label htmlFor="project-edition">Edition</label>
        <Select id="project-edition" value={edition} onChange={(v) => setEdition(v as Edition)}
          options={[{ value: "materials", label: "Materials" }, { value: "quantum", label: "Quantum" }]} />
        <Button variant="primary" {...blocked} onPress={() => {
          if (name.trim() === "") return;
          p.onCreate(name.trim(), edition);
          setName("");
        }}>Create project</Button>
      </section>
      <section aria-label="Projects">
        <h2>Your projects</h2>
        <label htmlFor="project-search">Search</label>
        <Input id="project-search" value={p.search.q} onChange={(q) => filter({ q })} />
        <Checkbox id="project-archived" label="Archived" checked={p.search.archived} onChange={(archived) => filter({ archived })} />
        <Checkbox id="project-deleted" label="Deleted" checked={p.search.deleted} onChange={(deleted) => filter({ deleted })} />
        <ActionError error={p.actionError} onReload={p.onReload} />
        {p.loadError ? <RouteError error={p.loadError} onRetry={p.onReload} /> : null}
        {p.projects === null && !p.loadError ? <Spinner label="Loading" /> : null}
        {p.projects?.length === 0 ? <RouteEmpty title="No projects" body="Create a project or start from an example." /> : null}
        {p.projects && p.projects.length > 0 ? (
          <ProjectList items={p.projects} retentionDays={p.retentionDays} onOpen={p.onOpen} onRename={p.onRename}
            onDuplicate={p.onDuplicate} onArchive={p.onArchive} onDelete={p.onDelete} onRestore={p.onRestore} />
        ) : null}
        <Pagination hasPrevious={p.search.cursor !== undefined} hasNext={p.nextCursor !== null} onPrevious={() => filter({})}
          onNext={() => { if (p.nextCursor !== null) p.onSearch({ ...p.search, cursor: p.nextCursor }); }} />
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
  // The delete dialog states the restore days, so the list waits for them.
  const rows = list.data && capabilities.data ? toProjectRows(list.data) : null;
  return (
    <HomeView starters={starterCards(modules)} projects={rows} retentionDays={capabilities.data?.retentionDays ?? 0}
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
