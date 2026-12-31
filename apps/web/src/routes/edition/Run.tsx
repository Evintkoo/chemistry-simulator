import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Result } from "@bstudio/domain-core";
import type { ArtifactListResponse, AttemptSnapshot, AttemptState, Edition, JobResponse, MetricValueProps, ResultManifest, RunTemplateProps } from "@bstudio/contracts";
import { Button, DiagnosticsPanel, ExportDialog, Heading, MetricValue, NetworkStatus, ProvenancePanel, Spinner, StatusChip, statusWord, Menu, Panel } from "@bstudio/ui";
import { Tabs } from "radix-ui";
import { ResultsTable, ScientificChart, type StageData } from "@bstudio/ui-science";
import { sendOnce, type ApiError, type StreamView } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import { download, figureName } from "../../app/editionKit.ts";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteEmpty, PageError, RouteNotFound } from "../../app/errors.tsx";
import { rerunLive } from "../../app/attemptActions.ts";
import { useApi } from "../../app/providers.tsx";
import { useAction } from "../../app/useAction.ts";
import { useExport } from "../../features/export/api/queries.ts";
import { artifactsQuery, attemptQuery, runsQuery, useAttemptStream } from "../../features/results/api/queries.ts";
import { artifactWindows } from "../../features/results/model/artifactDownload.ts";
import { arrangeSummary, summaryLabel } from "../../features/results/model/summary.ts";
import { LargeArtifacts } from "../../features/results/ui/LargeArtifacts.tsx";
import { useStartStructure } from "../../features/live/application/useStartStructure.ts";
import { useLiveRun } from "../../features/live/application/useLiveRun.ts";
import { replayStartsItself, stagePhase } from "../../features/live/model/runStage.ts";
import { reducedUnits } from "../../features/live/model/units.ts";
import { seeing } from "../../features/live/model/explain.ts";
import { SimulationMenu } from "../../features/live/ui/SimulationMenu.tsx";
import { LiveStage } from "../../features/live/ui/LiveStage.tsx";
import { type StageParts } from "../../features/live/ui/RunStage.tsx";
import { useStageHost } from "../../features/live/ui/StageHost.tsx";
import { KeyNumbers, VerdictPanel } from "../../features/live/ui/ResultPanels.tsx";
import "./run.css";
import { seriesToTable, toMetricRows, toMonitorProps, validityOf } from "../../features/results/model/viewModels.ts";

export type RunViewProps = {
  readonly stream: StreamView;
  readonly artifacts: ArtifactListResponse | null;
  readonly artifactHref: (id: string, offset: number, count: number) => string;
  readonly extraViews: RunTemplateProps["views"];
  readonly view: string;
  readonly actionError: ApiError | null;
  /** The picture of the run, with its transport and panels. */
  readonly stage?: React.ReactNode;
  /** The "Study" button, for runs a study starts from. */
  readonly study?: React.ReactNode;
  /** The ⋯ menu of the simulation; the other runs are listed in it. */
  readonly more?: (runs: React.ComponentProps<typeof Menu>["items"]) => React.ReactNode;
  /** What this run calculated, under the title. */
  readonly line?: string | null | undefined;
  /** The runs of this simulation, oldest first, and which one is on screen. */
  readonly runs?: React.ComponentProps<typeof Menu>["items"];
  readonly current?: number;
  readonly exportState: Pick<React.ComponentProps<typeof ExportDialog>, "status" | "sha256" | "href"> & { readonly error: ApiError | null };
  onView(id: string): void;
  onCancel(): void;
  onRetry(): void;
  onResume(): void;
  onExport(): void;
  onReload(): void;
};

function provenance(snapshot: AttemptSnapshot, manifest: ResultManifest | null) {
  return [
    { label: "Attempt", value: snapshot.id, copyable: true },
    { label: "Recipe", value: snapshot.recipeId, copyable: true },
    ...(manifest ? [
      { label: "Config SHA-256", value: manifest.config_sha256, copyable: true },
      { label: "Engine", value: `${manifest.engine.name} ${manifest.engine.version}` },
      { label: "Seed", value: manifest.seed === null ? "none" : String(manifest.seed) },
    ] : []),
  ];
}

function SummaryValues({ rows }: { readonly rows: readonly MetricValueProps[] }) {
  const { main, details } = arrangeSummary(rows);
  const value = ({ name, ...row }: (typeof main)[number]) => <MetricValue key={name} {...row} />;
  return (
    <>
      {main.map(value)}
      {details.length > 0 && (
        <details>
          <summary>Bookkeeping values</summary>
          {details.map(value)}
        </details>
      )}
    </>
  );
}

export function RunView(p: RunViewProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [selected, setSelected] = useState(true);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { snapshot, series, warnings } = p.stream;
  const manifest = p.artifacts?.manifest ?? null;
  const validity = validityOf(snapshot);
  const rows: MetricValueProps[] = toMetricRows(snapshot, manifest);
  const table = seriesToTable(series);
  const limitations = manifest?.limitations ?? [];
  // One request serves only so much: a larger artifact is downloaded in parts instead of linked.
  const files = (p.artifacts?.artifacts ?? []).map((a) => ({ info: a, windows: artifactWindows(a) }));
  const csv = (figure: string) => (text: string) => download(new Blob([text], { type: "text/csv" }), figureName(snapshot.id, figure, "csv"));

  const events = toMonitorProps(p.stream).events;
  const summary = (
    <>
      <h3>Results</h3>
      {rows.length === 0 ? <RouteEmpty title="No values yet" body="Values appear when the run has stored them." />
        : <SummaryValues rows={rows} />}
    </>
  );
  const named = { ...table, y: table.y.map((c) => ({ ...c, label: summaryLabel(c.id) })) };
  const data = series.length === 0 ? <RouteEmpty title="No stored metrics" body="This run has sent no metrics." /> : (
    <>
      <ScientificChart title="Metrics" table={named} validity={validity} limitations={limitations} onDownloadCsv={csv("metrics")}
        onDownloadPng={(png) => download(png, figureName(snapshot.id, "metrics", "png"))} />
      <ResultsTable caption="Metrics" table={named} validity={validity} onDownloadCsv={csv("metrics")} />
    </>
  );
  const record = (
    <>
      <h3>Diagnostics</h3>
      <DiagnosticsPanel warnings={warnings.map((code) => ({ code, message: code }))} errorCode={snapshot.errorCode} limitations={limitations} />
      {events.length > 0 && (
        <>
          <h3>Events</h3>
          <ol className="ui-plain" aria-label="Events">{events.map((e) => <li key={e.seq}>{e.text}</li>)}</ol>
        </>
      )}
      <h3>Provenance and files</h3>
      <ProvenancePanel entries={provenance(snapshot, manifest)}
        artifacts={files.filter((f) => f.windows.length === 1).map(({ info: a, windows }) => ({
          name: a.name, bytes: a.bytes, sha256: a.sha256, href: p.artifactHref(a.id, 0, windows[0]!.count),
        }))} />
      <LargeArtifacts artifacts={files.filter((f) => f.windows.length > 1).map((f) => f.info)}
        url={(id, w) => p.artifactHref(id, w.offset, w.count)} />
    </>
  );
  // One address parameter names the view: a measurement by its id, or one of the two other tabs.
  const measurements = [{ id: "status", label: "Summary", content: summary }, ...p.extraViews];
  const tab = p.view === "data" ? "data" : p.view === "record" || p.view === "diagnostics" || p.view === "provenance" ? "record" : "measurements";
  const shown = measurements.some((v) => v.id === p.view) ? p.view : "status";
  const tabs = (value: string, label: string, views: readonly { id: string; label: string; content: React.ReactNode }[]) => (
    <Tabs.Root value={value} onValueChange={(id) => p.onView(id === "measurements" ? "status" : id)}>
      <Tabs.List className="ui-tabs" aria-label={label}>
        {views.map((v) => <Tabs.Trigger key={v.id} value={v.id} className="ui-tab">{v.label}</Tabs.Trigger>)}
      </Tabs.List>
      {views.map((v) => <Tabs.Content key={v.id} value={v.id} className="ui-tab-content">{v.content}</Tabs.Content>)}
    </Tabs.Root>
  );
  // Closed until asked for, by the reader or by an address that names a view.
  const open = chosen ?? p.view !== "status";
  return (
    <div className="ui-page">
      <div className="ui-page-head">
        <Heading level={1}>{snapshot.projectName}</Heading>
        <div className="ui-row">
          {p.study}
          <Button variant="secondary" onPress={() => setExportOpen(true)}>Export</Button>
          <span data-state={snapshot.state}><StatusChip state={snapshot.state} validity={snapshot.validity} /></span>
          {p.more
            ? p.more((p.runs ?? []).length > 1 ? p.runs!.map((r, i) => (i === p.current ? { ...r, label: `${r.label} (shown)` } : r)) : [])
            : p.runs && p.runs.length > 1 && <Menu label={`Run ${(p.current ?? 0) + 1} of ${p.runs.length}`} items={p.runs} />}
          {/* "Live" says nothing next to a run's own state; a lost or stale connection does. */}
          {p.stream.connectivity.status !== "live" && <NetworkStatus {...p.stream.connectivity} />}
        </div>
      </div>
      {p.line && <p className="run-line">{p.line}</p>}
      <ActionError error={p.actionError} onReload={p.onReload} />
      {p.stage}
      <section className="run-details" aria-label="Analysis">
        <details open={open}>
          <summary onClick={(e) => { e.preventDefault(); setChosen(!open); }}><h2>Analysis</h2></summary>
          {tabs(tab, "Analysis", [
            { id: "measurements", label: "Measurements", content: tabs(shown, "Measurements", measurements) },
            { id: "data", label: "Data", content: data },
            { id: "record", label: "Record", content: record },
          ])}
        </details>
      </section>
      <ExportDialog open={exportOpen} attempts={[{ id: snapshot.id, label: `${snapshot.projectName} ${snapshot.action}`, selected }]}
        status={p.exportState.status} sha256={p.exportState.sha256} href={p.exportState.href} onToggle={() => setSelected((s) => !s)}
        onStart={() => { if (selected) p.onExport(); }} onClose={() => setExportOpen(false)} />
      <ActionError error={p.exportState.error} onReload={p.onReload} />
    </div>
  );
}

const RUNNING: ReadonlySet<AttemptState> = new Set(["queued", "starting", "running", "cancelling", "finalizing"]);
const ACTION_WORDS: Record<string, string> = {
  md: "molecular dynamics", mc: "Monte Carlo", relax: "relaxation", analyze: "analysis", scf: "electronic structure", field: "density and orbitals",
};

type Props = {
  readonly edition: Edition;
  readonly attemptId: string;
  readonly view: string;
  readonly module: EditionModule | undefined;
  /** The address asked for a study of this run. */
  readonly askStudy?: boolean;
  onView(id: string): void;
  onNavigate(to: string, options?: { replace: boolean }): void;
  /** Opens the comparison with this run chosen. */
  onCompare?(): void;
};

export function RunRoute({ edition, attemptId: asked, view, module, askStudy, onView, onNavigate, onCompare }: Props) {
  const api = useApi();
  const action = useAction();
  const exporter = useExport(api, asked);
  const [intents] = useState(() => new Map<string, string>());
  const attempt = useQuery({
    ...attemptQuery(api, asked),
    // What a queued run waits for changes without an event of its own.
    refetchInterval: (query) => (query.state.data?.state === "queued" ? 2000 : false),
  });
  const stream = useAttemptStream(api, attempt.data);
  // While another run is being read the one on screen stays, so that nothing blinks or jumps.
  const attemptId = stream?.snapshot.id ?? asked;
  const host = useStageHost();
  const [preview, setPreview] = useState<{ run: string; data: StageData } | null>(null);
  const artifacts = useQuery({
    ...artifactsQuery(api, attemptId, stream?.snapshot.state ?? ""),
    enabled: stream !== null,
  });
  const state = stream?.snapshot.state;
  const live = useLiveRun(api, attemptId, stream?.snapshot.action ?? "md", state !== undefined && RUNNING.has(state));
  const runs = useQuery({ ...runsQuery(api, stream?.snapshot.projectId ?? "", attemptId), enabled: stream !== null });
  const start = useStartStructure(api, stream?.snapshot ?? null, state !== undefined && RUNNING.has(state) && live.frame === null);
  // A later read that fails leaves the last values and the stale badge on screen, under the error.
  if (attempt.error && !attempt.data) return <PageError heading="Run" error={attempt.error as unknown as ApiError} onRetry={action.reload} />;
  if (!stream) return <Spinner label="Loading" />;
  // A rename sends no event: the simulation's name is the one last read.
  const snapshot = attempt.data?.id === stream.snapshot.id ? { ...stream.snapshot, projectName: attempt.data.projectName } : stream.snapshot;
  if (snapshot.edition !== edition) return <RouteNotFound />;
  const freeSlot = (ask: (attemptId: string) => Promise<Result<unknown, ApiError>>) => {
    const other = attempt.data?.waitingFor?.attemptId;
    if (other !== undefined) void action.run(() => ask(other), () => void attempt.refetch());
  };
  const open = (job: JobResponse) => onNavigate(`/${edition}/runs/${job.attempt.id}`);
  const follow = (path: "retryAttempt" | "resumeAttempt") => void action.run(
    () => sendOnce(intents, `${path}:${attemptId}`, (idempotencyKey) => api[path](attemptId, { idempotencyKey, live: rerunLive(snapshot) })),
    open,
  );
  // A new job of the same recipe, watched as the first one was.
  const runAgain = () => void action.run(
    () => sendOnce(intents, `again:${attemptId}`, (idempotencyKey) => api.submitJob(
      snapshot.projectId, { recipeId: snapshot.recipeId, ...(snapshot.live ? { live: true } : {}) }, { idempotencyKey })),
    open,
  );
  const { series, warnings, connectivity } = stream;
  const manifest = artifacts.data?.manifest ?? null;
  const monitor = toMonitorProps(stream);
  const actions = {
    onCancel: () => void action.run(() => api.cancelAttempt(attemptId)),
    onRetry: () => follow("retryAttempt"),
    onResume: () => follow("resumeAttempt"),
  };
  const running = RUNNING.has(snapshot.state);
  const ids = runs.data?.items.map((j) => j.attempt).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) ?? [];
  const setup = module?.setup?.(snapshot, {
    onPreview: (data) => setPreview(data ? { run: attemptId, data } : null),
    onRun: (id) => onNavigate(`/${edition}/runs/${id}`, { replace: true }),
  }) ?? null;
  const publish = host.publish(`${snapshot.projectName}: ${ACTION_WORDS[snapshot.action] ?? snapshot.action}`);
  const show = (parts: StageParts) => publish({ ...parts, setup });
  const phase = stagePhase({ state: snapshot.state, framesSeen: live.history.frames.length, paused: live.control.paused, pictured: live.pictured });
  const label = `${snapshot.projectName}: ${ACTION_WORDS[snapshot.action] ?? snapshot.action}`;
  const ended = (parts: StageParts) => (
    show({ ...parts, arrived: live.history.frames.length > 0, results: (
      <>
        <VerdictPanel snapshot={snapshot} monitor={monitor} {...actions} onAgain={runAgain} onCompare={onCompare} withSetup={setup !== null}
          onSettings={() => onNavigate(`/${edition}/projects/${snapshot.projectId}/experiments/new`)} />
        <KeyNumbers rows={toMetricRows(snapshot, manifest)} config={artifacts.data?.config as Record<string, unknown> | undefined} />
      </>
    ), panel: (
      <>
        {parts.panel}
        {live.history.frames.length > 0 && <Panel title="What you are seeing"><p>{seeing(snapshot.action, live.history)}</p></Panel>}
        {edition === "materials" && <p className="live-note">{reducedUnits(snapshot.action)}</p>}
      </>
    ) })
  );
  const stage = phase === "replay" || phase === "failed"
    ? (phase === "replay" && module?.replay?.(snapshot, { autoPlay: replayStartsItself(live.seen), last: live.frame, show: ended }))
      || ended({ data: live.frame ? { kind: "frame", frame: live.frame } : null,
        empty: phase === "failed" ? "The run failed, so there is no picture." : "This run has no picture. Its results are below." })
    : <LiveStage show={show} label={label} snapshot={snapshot} phase={phase} live={live} monitor={monitor} start={start} onCancel={actions.onCancel}
      queue={{
        waiting: attempt.data?.waitingFor,
        onFullSpeed: () => freeSlot((id) => api.setLiveControl(id, { paused: false, stepsPerSecond: 0 })),
        onCancel: () => freeSlot((id) => api.cancelAttempt(id)),
      }} />;
  return (
    <RunView runs={ids.map((a, i) => ({
      id: a.id, label: `Run ${i + 1} · ${statusWord(a.state, a.validity)}`, onSelect: () => onNavigate(`/${edition}/runs/${a.id}`, { replace: true }),
    }))} current={ids.findIndex((a) => a.id === attemptId)} stream={{ ...stream, snapshot }} artifacts={artifacts.data ?? null} view={view} onView={onView}
      more={(others) => <SimulationMenu edition={edition} projectId={snapshot.projectId} name={snapshot.projectName} runs={others} onNavigate={(to) => onNavigate(to)} />}
      study={module?.studySheet?.(snapshot, { asked: askStudy === true, onStarted: (to) => onNavigate(to) })}
      line={artifacts.data?.config ? module?.runLine?.(artifacts.data.config) : null}
      stage={<>{stage}{host.stage(preview?.run === attemptId ? { data: preview.data, badge: <span className="live-badge" role="status">Preview, not calculated</span>, note: running ? "These control the run that goes on." : undefined } : null)}</>}
      artifactHref={(id, offset, count) => api.artifactDataUrl(id, offset, count)}
      extraViews={module?.views(snapshot, { series, warnings, connectivity }) ?? []}
      actionError={action.error ?? live.error ?? ((attempt.error ?? artifacts.error) as ApiError | null)} exportState={exporter}
      {...actions} onExport={() => void exporter.start([attemptId])} onReload={action.reload} />
  );
}
