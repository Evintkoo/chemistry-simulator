import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ArtifactListResponse, AttemptSnapshot, Edition, MetricValueProps, ResultManifest, RunTemplateProps } from "@bstudio/contracts";
import { Button, DiagnosticsPanel, ExecutionMonitor, ExportDialog, MetricValue, ProvenancePanel, RunStatus, RunTemplate, Spinner } from "@bstudio/ui";
import { ResultsTable, ScientificChart } from "@bstudio/ui-science";
import { sendOnce, type ApiError, type StreamView } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import { download, figureName } from "../../app/editionKit.ts";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteEmpty, PageError, RouteNotFound } from "../../app/errors.tsx";
import { useApi } from "../../app/providers.tsx";
import { useAction } from "../../app/useAction.ts";
import { useExport } from "../../features/export/api/queries.ts";
import { artifactsQuery, attemptQuery, useAttemptStream } from "../../features/results/api/queries.ts";
import { artifactWindows } from "../../features/results/model/artifactDownload.ts";
import { arrangeSummary } from "../../features/results/model/summary.ts";
import { LargeArtifacts } from "../../features/results/ui/LargeArtifacts.tsx";
import { seriesToTable, toMetricRows, toMonitorProps, validityOf } from "../../features/results/model/viewModels.ts";

export type RunViewProps = {
  readonly stream: StreamView;
  readonly artifacts: ArtifactListResponse | null;
  readonly artifactHref: (id: string, offset: number, count: number) => string;
  readonly extraViews: RunTemplateProps["views"];
  readonly view: string;
  readonly actionError: ApiError | null;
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
  const { snapshot, series, warnings } = p.stream;
  const manifest = p.artifacts?.manifest ?? null;
  const validity = validityOf(snapshot);
  const rows: MetricValueProps[] = toMetricRows(snapshot, manifest);
  const table = seriesToTable(series);
  const limitations = manifest?.limitations ?? [];
  // One request serves only so much: a larger artifact is downloaded in parts instead of linked.
  const files = (p.artifacts?.artifacts ?? []).map((a) => ({ info: a, windows: artifactWindows(a) }));
  const csv = (figure: string) => (text: string) => download(new Blob([text], { type: "text/csv" }), figureName(snapshot.id, figure, "csv"));

  const summary = (
    <>
      <ActionError error={p.actionError} onReload={p.onReload} />
      <ExecutionMonitor {...toMonitorProps(p.stream)} onCancel={p.onCancel} onRetry={p.onRetry} onResume={p.onResume} />
      <h2>Results</h2>
      {rows.length === 0 ? <RouteEmpty title="No values yet" body="Values appear when the run has stored them." />
        : <SummaryValues rows={rows} />}
      <Button variant="secondary" onPress={() => setExportOpen(true)}>Export</Button>
      <ExportDialog open={exportOpen} attempts={[{ id: snapshot.id, label: `${snapshot.projectName} ${snapshot.action}`, selected }]}
        status={p.exportState.status} sha256={p.exportState.sha256} href={p.exportState.href} onToggle={() => setSelected((s) => !s)}
        onStart={() => { if (selected) p.onExport(); }} onClose={() => setExportOpen(false)} />
      <ActionError error={p.exportState.error} onReload={p.onReload} />
    </>
  );
  const data = series.length === 0 ? <RouteEmpty title="No live metrics" body="This run has sent no metrics." /> : (
    <>
      <ScientificChart title="Live metrics" table={table} validity={validity} limitations={limitations} onDownloadCsv={csv("metrics")}
        onDownloadPng={(png) => download(png, figureName(snapshot.id, "metrics", "png"))} />
      <ResultsTable caption="Live metrics" table={table} validity={validity} onDownloadCsv={csv("metrics")} />
    </>
  );
  const views: RunTemplateProps["views"] = [
    { id: "status", label: "Summary", content: summary },
    { id: "data", label: "Data", content: data },
    ...p.extraViews,
    { id: "diagnostics", label: "Diagnostics", content: (
      <DiagnosticsPanel warnings={warnings.map((code) => ({ code, message: code }))} errorCode={snapshot.errorCode} limitations={limitations} />
    ) },
    { id: "provenance", label: "Provenance", content: (
      <>
        <ProvenancePanel entries={provenance(snapshot, manifest)}
          artifacts={files.filter((f) => f.windows.length === 1).map(({ info: a, windows }) => ({
            name: a.name, bytes: a.bytes, sha256: a.sha256, href: p.artifactHref(a.id, 0, windows[0]!.count),
          }))} />
        <LargeArtifacts artifacts={files.filter((f) => f.windows.length > 1).map((f) => f.info)}
          url={(id, w) => p.artifactHref(id, w.offset, w.count)} />
      </>
    ) },
  ];
  return (
    <RunTemplate heading={`${snapshot.projectName}: ${snapshot.action}`} views={views}
      view={views.some((v) => v.id === p.view) ? p.view : "status"} onView={p.onView}
      status={<RunStatus state={snapshot.state} phase={snapshot.phase} progress={toMonitorProps(p.stream).progress} />} />
  );
}

type Props = {
  readonly edition: Edition;
  readonly attemptId: string;
  readonly view: string;
  readonly module: EditionModule | undefined;
  onView(id: string): void;
  onNavigate(to: string): void;
};

export function RunRoute({ edition, attemptId, view, module, onView, onNavigate }: Props) {
  const api = useApi();
  const action = useAction();
  const exporter = useExport(api);
  const [intents] = useState(() => new Map<string, string>());
  const attempt = useQuery(attemptQuery(api, attemptId));
  const stream = useAttemptStream(api, attempt.data);
  const artifacts = useQuery({
    ...artifactsQuery(api, attemptId, stream?.snapshot.state ?? ""),
    enabled: stream !== null,
  });
  // A later read that fails leaves the last values and the stale badge on screen, under the error.
  if (attempt.error && !attempt.data) return <PageError heading="Run" error={attempt.error as unknown as ApiError} onRetry={action.reload} />;
  if (!stream) return <Spinner label="Loading" />;
  if (stream.snapshot.edition !== edition) return <RouteNotFound />;
  const follow = (path: "retryAttempt" | "resumeAttempt") => void action.run(
    () => sendOnce(intents, `${path}:${attemptId}`, (idempotencyKey) => api[path](attemptId, { idempotencyKey })),
    (job) => onNavigate(`/${edition}/runs/${job.attempt.id}`),
  );
  const { series, warnings, connectivity } = stream;
  return (
    <RunView stream={stream} artifacts={artifacts.data ?? null} view={view} onView={onView}
      artifactHref={(id, offset, count) => api.artifactDataUrl(id, offset, count)}
      extraViews={module?.views(stream.snapshot, { series, warnings, connectivity }) ?? []}
      actionError={action.error ?? ((attempt.error ?? artifacts.error) as ApiError | null)} exportState={exporter}
      onCancel={() => void action.run(() => api.cancelAttempt(attemptId))} onRetry={() => follow("retryAttempt")}
      onResume={() => follow("resumeAttempt")} onExport={() => void exporter.start([attemptId])} onReload={action.reload} />
  );
}
