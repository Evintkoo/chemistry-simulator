// Every page view on the plan 01 fixtures, plus the science components and both workers, chosen by ?view=.
import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ExportDialog, Tooltip } from "@bstudio/ui";
import { createArtifactClient, createMeshClient, ScientificChart, SimulationStage } from "@bstudio/ui-science";
import "../../../packages/design-tokens/theme.css";
import { AboutView } from "../../../apps/web/src/routes/public/About.tsx";
import { Docs } from "../../../apps/web/src/routes/public/Docs.tsx";
import { NotFound } from "../../../apps/web/src/routes/public/NotFound.tsx";
import { HomeView } from "../../../apps/web/src/routes/projects/Home.tsx";
import { ProjectView } from "../../../apps/web/src/routes/projects/Project.tsx";
import { JobsView } from "../../../apps/web/src/routes/jobs/Jobs.tsx";
import { RunView } from "../../../apps/web/src/routes/edition/Run.tsx";
import { CompareBoard } from "../../../apps/web/src/features/comparison/ui/CompareBoard.tsx";
import { EXAMPLES } from "../../../apps/web/src/features/projects/model/examples.ts";
import { SettingsView } from "../../../apps/web/src/routes/settings/Settings.tsx";
import { toQueueRows } from "../../../apps/web/src/features/jobs/model/viewModels.ts";
import * as fx from "../fixtures.ts";

const intents: unknown[][] = [];
Object.assign(window, { __intents: intents });
const intent = (name: string) => (...args: unknown[]) => void intents.push([name, ...args]);
const live = { status: "live", lastConfirmedAt: 0 } as const;
const table = {
  x: { id: "step", label: "step", unit: "", values: [0, 1, 2] },
  y: [{ id: "e", label: "E", unit: "epsilon", values: [-1, null, -2] }],
};
const listIntents = { onRename: intent("rename"), onDuplicate: intent("duplicate"), onArchive: intent("archive"), onDelete: intent("delete") };

function ArtifactProbe() {
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    const worker = new Worker(new URL("../../../packages/ui-science/src/fields/artifact.worker.ts", import.meta.url), { type: "module" });
    const client = createArtifactClient(worker, () => {});
    const artifact = fx.artifactListMd.artifacts.find((a) => a.dtype !== null);
    if (artifact) void client.rows(artifact, 0, 1, new AbortController().signal).then((r) => setStatus(r.ok ? "read" : r.error));
    return () => client.dispose();
  }, []);
  return <main><h1>Artifact reader</h1>{status ? <p data-ready>{status}</p> : null}</main>;
}

function MeshProbe() {
  const [triangles, setTriangles] = useState<number | null>(null);
  useEffect(() => {
    const worker = new Worker(new URL("../../../packages/ui-science/src/fields/mesh.worker.ts", import.meta.url), { type: "module" });
    const client = createMeshClient(worker);
    const n = 16;
    const h = 4 / (n - 1);
    const field = Float64Array.from({ length: n ** 3 }, (_, i) => {
      const at = (index: number) => -2 + index * h;
      return Math.exp(-(at(Math.floor(i / (n * n))) ** 2 + at(Math.floor(i / n) % n) ** 2 + at(i % n) ** 2));
    });
    const grid = { origin: [-2, -2, -2], axes: [[h, 0, 0], [0, h, 0], [0, 0, h]], shape: [n, n, n] } as const;
    void client.mesh({ kind: "isosurface", field, grid: grid as never, iso: Math.exp(-1) }, new AbortController().signal)
      .then((r) => setTriangles(r.ok && "indices" in r.value ? r.value.indices.length / 3 : 0));
    return () => client.dispose();
  }, []);
  return <main><h1>Isosurface</h1>{triangles ? <p data-ready>{triangles} triangles</p> : null}</main>;
}

const succeeded = {
  snapshot: fx.attemptSucceeded, warnings: [], connectivity: live,
  series: [{ seq: 1, step: 10, values: { energy_total: -1 } }, { seq: 2, step: 20, values: { energy_total: -1.01 } }],
};

const views: Record<string, () => ReactNode> = {
  home: () => <HomeView examples={EXAMPLES} questions={[]} jobs={fx.jobList.items} network={live} busy={false} actionError={null} now={0}
    onRun={intent("run")} onSetUp={intent("setUp")} onQuestion={intent("question")} onReload={intent("reload")} />,
  project: () => <ProjectView project={fx.projectDetail} jobs={fx.jobList} hasEditionPages retentionDays={30} actionError={null}
    onReload={intent("reload")} onOpenRun={intent("openRun")} onCancelRun={intent("cancel")} onRetryRun={intent("retry")}
    onResumeRun={intent("resume")} {...listIntents} />,
  jobs: () => <JobsView rows={toQueueRows(fx.jobList)} queue={fx.capabilities.queue} search={{}} network={live} loadError={null}
    actionError={null} nextCursor={null} onSearch={intent("search")} onReload={intent("reload")} onOpen={intent("open")}
    onCancel={intent("cancel")} onRetry={intent("retry")} onResume={intent("resume")} />,
  run: () => <RunView stream={succeeded} artifacts={fx.artifactListMd} artifactHref={(id) => `/api/v1/artifacts/${id}/data`}
    extraViews={[]} view="status" actionError={null} exportState={{ status: "idle", sha256: null, href: null, error: null }}
    onView={intent("view")} onCancel={intent("cancel")} onRetry={intent("retry")} onResume={intent("resume")}
    onExport={intent("export")} onReload={intent("reload")} />,
  compare: () => <main><h1>Compare</h1><CompareBoard candidates={[{ id: fx.attemptSucceeded.id, simulation: "Run", line: "Today" }]}
    chosen={fx.comparison.series.map((r) => r.attemptId)} names={["A", "B"]} result={fx.comparison} differences={fx.comparison.differences}
    compared="yes" setupOf={() => null} refused={[]} allowable={false} unfit={[]} extra={null} exportLink={null} onOlder={null}
    onToggle={intent("toggle")} onAnyway={intent("anyway")} onExport={intent("export")} /></main>,
  settings: () => <SettingsView preferences={fx.preferences} storage={fx.capabilities.storage} retentionDays={30} log={[]}
    jobs={fx.jobList} actionError={null} onPreferences={intent("preferences")} onDiagnostics={intent("diagnostics")}
    onDownloadLog={intent("log")} onReload={intent("reload")} />,
  docs: () => <Docs />,
  about: () => <AboutView version="dev" commit="dev" health={fx.health} error={null} lastConfirmedAt={0} />,
  "not-found": () => <NotFound />,
  // The 3D stage: its styles, shaders and picture must pass the policy.
  viewport: () => <main><h1>Viewport</h1><SimulationStage label="Atoms" selectedIds={[]} onSelect={intent("select")}
    data={{ kind: "structure", unit: "sigma", cell: null, atoms: [{ id: 1, position: [0, 0, 0], species: "A", colorIndex: 0, radius: 0.5 }] }} /></main>,
  chart: () => <main><h1>Chart</h1><ScientificChart title="Energy" table={table} validity="accepted" limitations={[]}
    onDownloadCsv={intent("csv")} /></main>,
  tooltip: () => <main><h1>Tooltip</h1><Tooltip content="Total energy"><button type="button">Energy</button></Tooltip></main>,
  dialog: () => <main><h1>Dialog</h1><ExportDialog open attempts={[{ id: "a1", label: "Run", selected: true }]} status="idle"
    sha256={null} href={null} onToggle={intent("toggle")} onStart={intent("start")} onClose={intent("close")} /></main>,
  mesh: () => <MeshProbe />,
  artifact: () => <ArtifactProbe />,
};

// The probes of the workers mark themselves ready when the worker has answered.
function Ready({ view }: { readonly view: string }) {
  const render = views[view] ?? views["not-found"];
  return (
    <>
      {render?.()}
      {view === "mesh" || view === "artifact" ? null : <span data-ready hidden />}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing");
createRoot(root).render(<Ready view={new URLSearchParams(location.search).get("view") ?? "home"} />);
