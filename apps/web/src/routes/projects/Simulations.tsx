// My simulations: every simulation and its runs, with filters and actions on several at once.
import { useEffect, useState } from "react";
import type { AttemptSnapshot, Edition, ProjectSummary } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import {
  FilterBar, Menu, NetworkStatus, Pagination, QueueTemplate, SegmentedControl, Sheet, SimulationList, Spinner, type MenuItem,
} from "@bstudio/ui";
import { sendOnce, type ApiError } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import { rerunLive } from "../../app/attemptActions.ts";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteError } from "../../app/errors.tsx";
import { perform, runFlow } from "../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../app/providers.tsx";
import { parseSimulationsSearch, type SimulationsSearch } from "../../app/search.ts";
import { useAction } from "../../app/useAction.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { useAllSimulations } from "../../features/projects/api/queries.ts";
import { EXAMPLES, setUpFlow } from "../../features/projects/model/examples.ts";
import { DAYS, dayOf, freeName, isProblem, isRunning } from "../../features/projects/model/simulations.ts";
import { JobsRoute } from "../jobs/Jobs.tsx";
import { SimulationItem } from "./SimulationItem.tsx";
import "./projects.css";

/** The default setup behind "New simulation", by kind. */
const KINDS: readonly { edition: Edition; label: string; example: string }[] = [
  { edition: "materials", label: "Atoms in a box", example: "lj-liquid" },
  { edition: "quantum", label: "Molecule", example: "h2" },
];

type Props = {
  readonly search: SimulationsSearch;
  readonly modules: ReadonlyMap<Edition, EditionModule>;
  onSearch(next: SimulationsSearch): void;
  onNavigate(to: string): void;
  onCompare(edition: Edition, runs: string[]): void;
};

const PAGE = 50;

const many = (n: number) => `${n} ${n === 1 ? "simulation" : "simulations"}`;

export function SimulationsRoute(p: Props) {
  const toggle = (
    <SegmentedControl label="List" value={p.search.view ?? "simulations"}
      options={[{ value: "simulations", label: "Simulations" }, { value: "runs", label: "Runs" }]}
      onChange={(view) => p.onSearch(view === "runs" ? { view: "runs" } : {})} />
  );
  return p.search.view === "runs" ? (
    <JobsRoute search={p.search} toolbar={toggle} onNavigate={p.onNavigate}
      onSearch={(next) => p.onSearch({ view: "runs", ...next })} />
  ) : (
    <SimulationsPage {...p} toggle={toggle} />
  );
}

function SimulationsPage({ search, modules, onSearch, onNavigate, onCompare, toggle }: Props & { readonly toggle: React.ReactNode }) {
  const api = useApi();
  const network = useConnectivity();
  const action = useAction();
  const capabilities = useCapabilities();
  const [intents] = useState(() => new Map<string, string>());
  const list = useAllSimulations(api, search);
  const runs = useRunPages(api, {});
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<readonly ProjectSummary[] | null>(null);
  const days = capabilities.data?.retentionDays ?? 30;

  // Every run is read: an old simulation may have run a moment ago.
  const { older, reading } = runs;
  useEffect(() => {
    if (older && !reading) older();
  }, [older, reading]);
  // The newest run of each simulation. Runs come in the order their jobs were made, which a rerun does not follow.
  const latest = new Map<string, AttemptSnapshot>();
  for (const { attempt } of runs.jobs?.items ?? []) {
    const known = latest.get(attempt.projectId);
    if (!known || attempt.createdAt > known.createdAt) latest.set(attempt.projectId, attempt);
  }

  const items = runs.jobs && !runs.older ? list.items : null;
  const at = (s: ProjectSummary) => latest.get(s.id)?.createdAt ?? s.createdAt;
  const shown = (items ?? [])
    .filter((s) => (search.only === "running" ? isRunning(latest.get(s.id)) : search.only === "problems" ? isProblem(latest.get(s.id)) : true))
    .sort((a, b) => at(b).localeCompare(at(a)));
  const page = Math.max(0, Math.min(Number(search.cursor) || 0, Math.ceil(shown.length / PAGE) - 1));
  const visible = shown.slice(page * PAGE, (page + 1) * PAGE);
  const now = new Date();
  const groups = DAYS.map((day) => ({ day, rows: visible.filter((s) => dayOf(at(s), now) === day) })).filter((g) => g.rows.length > 0);
  const chosen = visible.filter((s) => selected?.has(s.id));
  const error = list.error ?? runs.error;

  const set = (change: Partial<SimulationsSearch>) => {
    const { cursor: _, ...rest } = { ...search, ...change };
    setSelected(null);
    onSearch(parseSimulationsSearch(rest));
  };

  /** One request after another; the first refusal stops and is shown. */
  const each = (rows: readonly ProjectSummary[], send: (s: ProjectSummary) => Promise<Result<unknown, ApiError>>) =>
    void action.run(async () => {
      for (const row of rows) {
        const reply = await send(row);
        if (!reply.ok) return err(reply.error);
      }
      return ok(null);
    }, () => setSelected(null));

  const archive = (s: ProjectSummary, archived: boolean) => api.updateProject(s.id, { archived }, { ifMatch: s.rowVersion });

  const menuOf = (s: ProjectSummary): MenuItem[] =>
    s.deletedAt !== null
      ? [{ id: "restore", label: "Restore", onSelect: () => each([s], (r) => api.restoreProject(r.id)) }]
      : [
          { id: "rename", label: "Rename", onSelect: () => setRenaming(s.id) },
          { id: "history", label: "History", href: `/${s.edition}/projects/${s.id}?view=history` },
          {
            id: "duplicate", label: "Duplicate",
            onSelect: () => each([s], (r) => api.createProject({ name: `${r.name} copy`, edition: r.edition, duplicateOf: r.id })),
          },
          {
            id: "archive", label: s.archivedAt === null ? "Archive" : "Unarchive",
            onSelect: () => each([s], (r) => archive(r, r.archivedAt === null)),
          },
          { id: "delete", label: "Delete", danger: true, onSelect: () => setDeleting([s]) },
        ];

  const create = (kind: (typeof KINDS)[number]) =>
    void action.run(async () => {
      const found = await api.listProjects({ q: kind.label, limit: 100 });
      if (!found.ok) return err(found.error);
      const example = EXAMPLES.find((e) => e.id === kind.example)!;
      return runFlow((e) => perform(api, null, e), setUpFlow(example, freeName(kind.label, found.value.items.map((i) => i.name))));
    }, ({ to }) => onNavigate(to));

  const unrun = chosen.find((s) => !latest.has(s.id));
  const incomparable = chosen.length < 2 ? "Choose two or more to compare."
    : new Set(chosen.map((s) => s.edition)).size > 1 ? "Choose simulations of one kind to compare."
    : unrun ? `${unrun.name} has not run, so there is nothing to compare.`
    : null;
  const empty = search.q ? `Nothing matches “${search.q}”.`
    : search.show === "deleted" ? "Nothing to restore."
    : search.show === "archived" ? "Nothing is archived."
    : search.only === "running" ? "Nothing is running."
    : search.only === "problems" ? "No run has a problem."
    : "No simulations yet. Start one from an example on Home.";

  return (
    <QueueTemplate heading="My simulations">
      <div className="sim-head">
        {toggle}
        <Menu label="New simulation" trigger="New simulation ▾" variant="primary"
          items={KINDS.filter((k) => modules.has(k.edition)).map((k) => ({ id: k.edition, label: k.label, onSelect: () => create(k), disabled: action.busy }))} />
      </div>
      {network.status === "live" ? null : <NetworkStatus status={network.status} lastConfirmedAt={network.lastConfirmedAt} />}
      <FilterBar
        search={{ label: "Search", value: search.q ?? "", onChange: (q) => set({ q }) }}
        segments={[
          { label: "Kind", value: search.kind ?? "", onChange: (kind) => set({ kind: kind as Edition }),
            options: [{ value: "", label: "All" }, { value: "materials", label: "Box" }, { value: "quantum", label: "Molecule" }] },
          { label: "State", value: search.only ?? "", onChange: (only) => set({ only: only as "running" }),
            options: [{ value: "", label: "All" }, { value: "running", label: "Running" }, { value: "problems", label: "Problems" }] },
        ]}
        picks={[{ label: "Show", value: search.show ?? "", onChange: (show) => set({ show: show as "deleted" }),
          options: [{ value: "", label: "Active" }, { value: "archived", label: "Archived" }, { value: "deleted", label: "Deleted" }] }]}>
        <button type="button" className="ui-btn" data-variant="secondary" aria-pressed={selected !== null}
          onClick={() => setSelected(selected === null ? new Set() : null)}>
          Select
        </button>
      </FilterBar>
      {selected !== null && (
        <div className="sim-bar" role="group" aria-label="Selected simulations">
          <span role="status">{chosen.length} selected</span>
          <button type="button" className="ui-btn" data-variant="ghost" onClick={() => setSelected(new Set(visible.map((s) => s.id)))}>
            Select all
          </button>
          {search.show === "deleted" ? (
            <button type="button" className="ui-btn" data-variant="secondary" disabled={chosen.length === 0}
              onClick={() => each(chosen, (s) => api.restoreProject(s.id))}>
              Restore
            </button>
          ) : (
            <>
              <button type="button" className="ui-btn" data-variant="secondary" disabled={chosen.length === 0}
                onClick={() => each(chosen, (s) => archive(s, search.show !== "archived"))}>
                {search.show === "archived" ? "Unarchive" : "Archive"}
              </button>
              <button type="button" className="ui-btn" data-variant="danger" disabled={chosen.length === 0} onClick={() => setDeleting(chosen)}>
                Delete
              </button>
              <button type="button" className="ui-btn" data-variant="secondary" disabled={incomparable !== null} aria-describedby={incomparable === null ? undefined : "compare-why"}
                onClick={() => onCompare(chosen[0]!.edition, chosen.map((s) => latest.get(s.id)!.id))}>
                Compare
              </button>
              {incomparable === null ? null : <span id="compare-why" className="sim-why">{incomparable}</span>}
            </>
          )}
        </div>
      )}
      <ActionError error={action.error} onReload={action.reload} />
      {error ? <RouteError error={error} onRetry={action.reload} /> : null}
      {items === null && !error ? <Spinner label="Loading" /> : null}
      {items !== null && shown.length === 0 ? <p className="sim-empty">{empty}</p> : null}
      {groups.map((group) => (
        <section key={group.day} className="sim-group" aria-label={group.day}>
          <h2>{group.day}</h2>
          <SimulationList label={group.day}>
            {group.rows.map((s) => (
              <SimulationItem key={s.id} project={s} latest={latest.get(s.id)} menu={menuOf(s)} dated={group.day === "Earlier"}
                {...(selected === null ? {} : {
                  selection: {
                    selected: selected.has(s.id),
                    onChange: (on: boolean) => setSelected(new Set(on ? [...selected, s.id] : [...selected].filter((id) => id !== s.id))),
                  },
                })}
                {...(renaming === s.id ? {
                  rename: {
                    onSave: (name: string) => {
                      setRenaming(null);
                      each([s], (r) => api.updateProject(r.id, { name }, { ifMatch: r.rowVersion }));
                    },
                    onCancel: () => setRenaming(null),
                  },
                } : {})}
                onStop={(aid) => void action.run(() => api.cancelAttempt(aid))}
                onRunAgain={(a) => void action.run(() => sendOnce(intents, `retry:${a.id}`, (idempotencyKey) => api.retryAttempt(a.id, { idempotencyKey, live: rerunLive(a) })))}
                onContinue={(a) => void action.run(() => sendOnce(intents, `resume:${a.id}`, (idempotencyKey) => api.resumeAttempt(a.id, { idempotencyKey, live: rerunLive(a) })))} />
            ))}
          </SimulationList>
        </section>
      ))}
      {shown.length > PAGE ? (
        <Pagination hasPrevious={page > 0} hasNext={(page + 1) * PAGE < shown.length}
          onPrevious={() => onSearch(parseSimulationsSearch({ ...search, cursor: page > 1 ? String(page - 1) : "" }))}
          onNext={() => onSearch({ ...search, cursor: String(page + 1) })} />
      ) : null}
      <Sheet open={deleting !== null} side="center" onClose={() => setDeleting(null)}
        title={deleting?.length === 1 ? `Delete ${deleting[0]!.name}?` : `Delete ${many(deleting?.length ?? 0)}?`}
        footer={
          <button type="button" className="ui-btn" data-variant="danger" onClick={() => {
            const rows = deleting ?? [];
            setDeleting(null);
            each(rows, (s) => api.deleteProject(s.id));
          }}>
            Delete
          </button>
        }>
        <p>{deleting?.length === 1 ? "It" : "They"} can be restored for {days} days.</p>
      </Sheet>
    </QueueTemplate>
  );
}
