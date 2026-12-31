// The start page: watch something at once, or go back to what was running.
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import type { AttemptSnapshot, Edition, JobListResponse } from "@bstudio/contracts";
import { err } from "@bstudio/domain-core";
import { HomeTemplate, NetworkStatus, StatusChip } from "@bstudio/ui";
import { canSubmit, type ApiError, type Connectivity } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { keeping, perform, runFlow, type Flow } from "../../app/flow.ts";
import { useApi, useConnectivity } from "../../app/providers.tsx";
import { useAction } from "../../app/useAction.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { EXAMPLES, runLiveFlow, setUpFlow, type Example } from "../../features/projects/model/examples.ts";
import { runFilesQuery } from "../../features/projects/api/queries.ts";
import { freeName, isRunning, setupLine } from "../../features/projects/model/simulations.ts";
import { ExampleGallery, type GalleryProps } from "./ExampleGallery.tsx";
import { RecentRuns } from "./RecentRuns.tsx";
import "./projects.css";

const DAY = 24 * 60 * 60 * 1000;

/** What to go back to: something running, or else a run that finished within the last day and has a verdict. */
export function toContinue(jobs: JobListResponse["items"], now: number): AttemptSnapshot | null {
  const running = jobs.find((j) => isRunning(j.attempt));
  const recent = jobs.find(
    ({ attempt: a }) => a.state === "succeeded" && a.validity !== null && a.finishedAt !== null && now - Date.parse(a.finishedAt) < DAY,
  );
  return (running ?? recent)?.attempt ?? null;
}

/** The questions a study answers, each with the example it starts from. */
export const QUESTIONS = [
  { id: "temperature", edition: "materials", example: "lj-liquid", name: "Energy and temperature", text: "How does energy change with temperature?" },
  { id: "bond", edition: "quantum", example: "h2", name: "Energy and bond length", text: "How does energy change with bond length?" },
] as const;
export type Question = (typeof QUESTIONS)[number];

export type HomeViewProps = Omit<GalleryProps, "offline"> & {
  readonly questions: readonly Question[];
  readonly jobs: JobListResponse["items"];
  readonly lines?: ReadonlyMap<string, string>;
  readonly network: Connectivity;
  readonly actionError: ApiError | null;
  readonly now: number;
  onQuestion(question: Question): void;
  onReload(): void;
};

export function HomeView(p: HomeViewProps) {
  const offline = canSubmit(p.network) ? null : "Server not reachable";
  const current = toContinue(p.jobs, p.now);
  return (
    <HomeTemplate heading="See atoms move and electrons settle">
      <p className="home-lead">Pick one and press Run live. It is calculated on this computer.</p>
      {offline !== null ? (
        <div className="home-offline" role="alert">
          <span>The server is not reachable. Start B-Studio on this computer; this page reconnects by itself.</span>
          <NetworkStatus status={p.network.status} lastConfirmedAt={p.network.lastConfirmedAt} />
        </div>
      ) : null}
      {current && (
        <section className="home-continue" aria-label="Continue">
          <span>
            Continue: <strong>{current.projectName}</strong>
          </span>
          <StatusChip state={current.state} validity={current.validity} />
          <a className="ui-btn" data-variant="primary" href={`/${current.edition}/runs/${current.id}`}>
            Open<span className="sr-only"> {current.projectName}</span>
          </a>
        </section>
      )}
      <ActionError error={p.failure ? null : p.actionError} onReload={p.onReload} />
      <ExampleGallery examples={p.examples} offline={offline} busy={p.busy} failure={p.failure} onRun={p.onRun} onSetUp={p.onSetUp} />
      {p.questions.length > 0 && (
        <section className="home-section" aria-label="Questions you can answer">
          <h2>Questions you can answer</h2>
          <div className="home-questions">
            {p.questions.map((q) => (
              <button key={q.id} type="button" className="ui-btn" data-variant="secondary" disabled={offline !== null || p.busy} onClick={() => p.onQuestion(q)}>
                {q.text}
              </button>
            ))}
          </div>
        </section>
      )}
      {p.jobs.length > 0 && (
        <section className="home-section" aria-label="Recent">
          <h2>Recent</h2>
          <RecentRuns jobs={p.jobs.slice(0, 3)} lines={p.lines} />
          <p>
            <a href="/simulations">All my simulations</a>
          </p>
        </section>
      )}
    </HomeTemplate>
  );
}

type Props = { readonly modules: ReadonlyMap<Edition, EditionModule>; onNavigate(to: string): void };

export function HomeRoute({ modules, onNavigate }: Props) {
  const api = useApi();
  const network = useConnectivity();
  const action = useAction();
  const runs = useRunPages(api, {});
  const [started, setStarted] = useState<string | null>(null);
  const recent = (runs.jobs?.items ?? []).slice(0, 3);
  const files = useQueries({ queries: recent.map((j) => runFilesQuery(api, j.attempt)) });
  const lines = new Map(recent.map((j, i) => [j.attempt.id, setupLine(undefined, files[i]?.data?.config)]));

  /** Names the new simulation after what it is, then makes it. */
  const make = (name: string, flow: (free: string) => Flow<{ to: string }>, key?: string, then = (to: string) => to) =>
    void action.run(async () => {
      const found = await api.listProjects({ q: name, limit: 100 });
      if (!found.ok) return err(found.error);
      const send = (e: Parameters<Parameters<typeof runFlow>[0]>[0]) => perform(api, null, e);
      return runFlow(key === undefined ? send : keeping(key, send), flow(freeName(name, found.value.items.map((i) => i.name))));
    }, ({ to }) => onNavigate(then(to)));

  const live = (example: Example, name: string, then?: (to: string) => string) => {
    const key = crypto.randomUUID();
    make(name, (free) => runLiveFlow(example, free, key), key, then);
  };

  return (
    <HomeView
      examples={EXAMPLES.filter((e) => modules.has(e.edition))}
      questions={QUESTIONS.filter((q) => modules.has(q.edition))}
      jobs={runs.jobs?.items ?? []}
      lines={lines}
      network={network}
      now={Date.now()}
      busy={action.busy}
      actionError={action.error}
      failure={started !== null && action.error ? { exampleId: started, reason: `${action.error.message} (${[action.error.code, action.error.traceId].filter(Boolean).join(", ")})` } : null}
      onReload={action.reload}
      onRun={(example) => {
        setStarted(example.id);
        live(example, example.name);
      }}
      onSetUp={(example) => {
        setStarted(null);
        make(example.name, (free) => setUpFlow(example, free));
      }}
      onQuestion={(q) => {
        setStarted(null);
        const example = EXAMPLES.find((e) => e.id === q.example)!;
        // The bond scan starts from a finished run of the molecule; the temperature sweep is set up in the designer.
        if (q.id === "bond") live(example, q.name, (to) => `${to}?view=scan`);
        else make(q.name, (free) => setUpFlow(example, free));
      }}
    />
  );
}
