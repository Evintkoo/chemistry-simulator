// The stored frames of an md or mc run. One frame is one row of positions, images and steps.
import { captionPng } from "@bstudio/ui-science";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ArtifactInfo, ArtifactListResponse, AttemptSnapshot, RunConfig, SeriesTable, ViewScene } from "@bstudio/contracts";
import { Button, ErrorNotice, Spinner, StatTile, VALIDITY_WORDS } from "@bstudio/ui";
import type { Api, ApiError } from "@bstudio/web-client";
import { RouteEmpty } from "../../../app/errors.tsx";
import { perform, runFlow, type Flow } from "../../../app/flow.ts";
import { useApi, useArtifactClient } from "../../../app/providers.tsx";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { validityOf } from "../../../features/results/model/viewModels.ts";
import type { Vec3 } from "../model/geometry.ts";
import { distance, frameLabel, nextFrame, unwrap } from "../model/trajectory.ts";
import { TrajectoryScrubber } from "../ui/TrajectoryScrubber.tsx";
import { TrajectoryViewport, type MeasureMode } from "../ui/TrajectoryViewport.tsx";
import { ViewError } from "../ui/ViewError.tsx";
import { saveFigure } from "./figures.ts";
import { useUrlSearch } from "./urlSearch.ts";

export type Frame = { readonly positions: Float64Array; readonly images: Int32Array; readonly step: number };
export type FrameArtifacts = { readonly positions: ArtifactInfo; readonly images: ArtifactInfo; readonly steps: ArtifactInfo };

const CACHED_FRAMES = 32;
const PLAY_MS = 100;

export function frameArtifacts(list: ArtifactListResponse): FrameArtifacts | null {
  // Stored artifacts are named after their files.
  const find = (name: string) => list.artifacts.find((a) => a.name === `${name}.bsar`);
  const positions = find("positions");
  const images = find("images");
  const steps = find("steps");
  return positions && images && steps && (positions.shape?.[0] ?? 0) > 0 ? { positions, images, steps } : null;
}

export function frameFlow(a: FrameArtifacts, index: number): Flow<Frame> {
  const wanted = [a.positions, a.images, a.steps];
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const next = wanted[replies.length];
    if (next) return { effect: { call: "rows", args: [next, index, 1] } };
    const [positions, images, steps] = replies.map((r) => (r as { value: unknown }).value) as [Float64Array, Int32Array, Uint32Array];
    return { done: { positions, images, step: steps[0]! } };
  };
}

/** Advances through loaded frames and stops when the page is hidden or the last frame is shown. */
export function usePlayback(o: {
  playing: boolean;
  index: number;
  count: number;
  loaded: ReadonlySet<number>;
  onSeek(i: number): void;
  onPause(): void;
  isHidden?(): boolean;
  intervalMs?: number;
}): void {
  const latest = useRef(o);
  latest.current = o;
  const hidden = () => (latest.current.isHidden ?? (() => document.hidden))();
  useEffect(() => {
    if (!o.playing) return;
    const tick = window.setInterval(() => {
      const s = latest.current;
      if (s.index >= s.count - 1) return s.onPause();
      const next = nextFrame({ ...s, hidden: hidden() });
      if (next !== null) s.onSeek(next);
    }, o.intervalMs ?? PLAY_MS);
    const visibility = () => {
      if (hidden()) latest.current.onPause();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [o.playing, o.intervalMs]);
}

/** Frames by index. A new wanted frame aborts the read of the previous one. */
export function useFrames(a: FrameArtifacts | null, index: number, playing: boolean) {
  const api = useApi();
  const client = useArtifactClient();
  const [cache, setCache] = useState<ReadonlyMap<number, Frame>>(new Map());
  const [error, setError] = useState<ApiError | null>(null);
  const [attempts, setAttempts] = useState(0);
  const count = a?.positions.shape?.[0] ?? 0;
  const want = !cache.has(index) ? index : playing && index + 1 < count && !cache.has(index + 1) ? index + 1 : null;
  useEffect(() => {
    if (!a || want === null) return;
    const abort = new AbortController();
    setError(null);
    runFlow((e) => perform(api, client, e, abort.signal), frameFlow(a, want)).then(
      (r) => {
        if (abort.signal.aborted) return;
        if (!r.ok) return setError(r.error);
        setCache((now) => new Map([...now, [want, r.value] as const].slice(-CACHED_FRAMES)));
      },
      (e: unknown) => {
        if (!abort.signal.aborted) throw e;
      },
    );
    return () => abort.abort();
  }, [a?.positions.id, want, attempts]);
  return { cache, error, retry: () => setAttempts((n) => n + 1) };
}

type ViewProps = { readonly api: Api; readonly run: AttemptSnapshot; readonly list: ArtifactListResponse; readonly artifacts: FrameArtifacts };

const summaryValue = (list: ArtifactListResponse, name: string): number | undefined =>
  (list.manifest?.summary as Record<string, { value: number } | undefined> | undefined)?.[name]?.value;

function Frames({ api, run, list, artifacts }: ViewProps) {
  const [search, setSearch] = useUrlSearch();
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<readonly number[]>([]);
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const count = artifacts.positions.shape![0]!;
  const index = Math.min(Number(search.frame ?? 0) || 0, count - 1);
  const unwrapped = search.unwrap === true;
  const mode: MeasureMode = search.mode === "minimum_image" ? "minimum_image" : "euclidean";
  const { cache, error, retry } = useFrames(artifacts, index, playing);
  const seek = (frame: number) => setSearch({ frame });
  usePlayback({ playing, index, count, loaded: new Set(cache.keys()), onSeek: seek, onPause: () => setPlaying(false) });

  // While a frame is being read the last shown one stays on screen.
  const last = useRef<{ frame: Frame; index: number } | null>(null);
  const current = cache.get(index);
  if (current) last.current = { frame: current, index };

  if (error) return <ErrorNotice title="The stored frames could not be read" code={error.code} traceId={error.traceId} onRetry={retry} />;
  const shown = last.current;
  if (!shown) return <Spinner label="Loading frame" />;

  const config = list.config as unknown as RunConfig;
  const ids = (config.structure as unknown as { atoms: { ids: number[] } }).atoms.ids;
  const cell: Vec3 = { x: summaryValue(list, "cell_x")!, y: summaryValue(list, "cell_y")!, z: summaryValue(list, "cell_z")! };
  const radius = 0.4 * (summaryValue(list, "lj_sigma") ?? 1);
  const species = (config.structure as unknown as { species?: readonly string[] }).species?.[0] ?? "Atom";
  const positions = unwrapped ? unwrap(shown.frame.positions, shown.frame.images, cell) : shown.frame.positions;
  const at = (i: number) => ({ x: positions[3 * i]!, y: positions[3 * i + 1]!, z: positions[3 * i + 2]! });
  const scene: ViewScene = {
    atoms: ids.map((id, i) => ({ id, position: [at(i).x, at(i).y, at(i).z], species, colorIndex: 0, radius })),
    cell: [[cell.x, 0, 0], [0, cell.y, 0], [0, 0, cell.z]],
    unit: "σ",
  };
  const table: SeriesTable = {
    x: { id: "id", label: "Atom", unit: "", values: ids },
    y: (["x", "y", "z"] as const).map((axis) => ({ id: axis, label: axis, unit: "σ", values: ids.map((_, i) => at(i)[axis]) })),
  };
  const sampler = run.action === "mc" ? "mc_nvt" : "nve";
  const dt = summaryValue(list, "dt") ?? null;
  const validity = validityOf(run);
  const pair = selected.map((id) => ids.indexOf(id)).filter((i) => i >= 0);
  const measured = pair.length === 2 ? distance(at(pair[0]!), at(pair[1]!), cell, mode) : null;
  const figure = `frame-${shown.index}`;

  const step = shown.frame.step;
  const savePicture = () => void capture.current?.()
    .then((view) => captionPng(view, [
      Object.values(frameLabel(sampler, step, dt)).filter(Boolean).join(", "), `Cell ${[cell.x, cell.y, cell.z].map((edge) => Number(edge.toPrecision(6))).join(" × ")} σ`,
      `Validity: ${VALIDITY_WORDS[validity]}`,
    ]))
    .then((png) => saveFigure(api, run.id, figure, png));

  return (
    <TrajectoryViewport scene={scene} positions={table} validity={validity} selectedIds={selected} unwrapped={unwrapped}
      mode={mode} distance={measured} captureRef={capture} onSelect={setSelected}
      onUnwrap={(v) => setSearch({ unwrap: v ? true : undefined })} onMode={(m) => setSearch({ mode: m })}
      onExportTable={(csv) => saveFigure(api, run.id, figure, csv)}
      readouts={(
        <div className="live-readouts">
          <div data-testid="frame_step" data-value={String(step)}>
            {sampler === "nve" ? <StatTile size="sm" label="Step (1)" value={step} precision={9} />
              : <StatTile size="sm" label="Move" value={step} precision={9} unit="moves" />}
          </div>
          {sampler === "nve" && dt !== null && (
            <div data-testid="frame_time" data-value={String(step * dt)}>
              <StatTile size="sm" label="Time" value={step * dt} precision={6} unit="τ" />
            </div>
          )}
        </div>
      )}
      transport={(
        <TrajectoryScrubber count={count} index={index} playing={playing}
          state={!current ? "loading" : validity === "accepted" ? "ready" : "partial"}
          onSeek={(i) => { setPlaying(false); seek(i); }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}>
          <Button variant="secondary" onPress={savePicture}>Save frame picture</Button>
        </TrajectoryScrubber>
      )} />
  );
}

export function TrajectoryView({ run }: { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const list = useQuery(artifactsQuery(api, run.id, run.state));
  if (list.error) return <ViewError error={list.error as unknown as ApiError} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Spinner label="Loading" />;
  const artifacts = frameArtifacts(list.data);
  if (!artifacts) return <RouteEmpty title="Not available" body="This run has no stored frames." />;
  return <Frames api={api} run={run} list={list.data} artifacts={artifacts} />;
}
