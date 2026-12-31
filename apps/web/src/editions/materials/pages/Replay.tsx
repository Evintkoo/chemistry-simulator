// The ended run on the stage: the stored frames of md and mc with a scrubber, the final geometry of a relaxation.
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ArtifactListResponse, AttemptSnapshot, RunConfig, ValidityState } from "@bstudio/contracts";
import { Button, ErrorNotice, StatTile, TransportBar, VALIDITY_WORDS } from "@bstudio/ui";
import { captionPng } from "@bstudio/ui-science";
import { keys, type ApiError } from "@bstudio/web-client";
import type { ReplayProps } from "../../../app/editionRegistry.ts";
import { perform, runFlow } from "../../../app/flow.ts";
import { useApi, useArtifactClient } from "../../../app/providers.tsx";
import { unwrap as unwrapResult } from "../../../app/query.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { validityOf } from "../../../features/results/model/viewModels.ts";
import { storedFlow, type Stored } from "../model/replay.ts";
import { frameLabel } from "../model/trajectory.ts";
import { StoredCharts } from "../../../features/live/ui/StoredCharts.tsx";
import { saveFigure } from "./figures.ts";
import { cellOf, relaxFlow } from "./relax.ts";
import { frameArtifacts, useFrames, usePlayback } from "./TrajectoryView.tsx";

/** The curves and speeds; a run whose files cannot be read simply shows none, the frames say why. */
function useStored(run: AttemptSnapshot, list: ArtifactListResponse | undefined): Stored | null {
  const api = useApi();
  const client = useArtifactClient();
  const read = useQuery({
    queryKey: keys.item("materials", "stored", run.id, run.state),
    queryFn: ({ signal }) => unwrapResult(runFlow((e) => perform(api, client, e, signal), storedFlow(list!))),
    enabled: list !== undefined,
  });
  return read.data ?? null;
}

type Props = ReplayProps & { readonly run: AttemptSnapshot };

const SPEEDS = [{ value: "200", label: "Slow" }, { value: "100", label: "Normal" }, { value: "50", label: "Fast" }];
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A PNG of what is on the stage, saying what it shows and how far to trust it. */
function PngButton({ run, figure, lines, validity, capture }: {
  readonly run: AttemptSnapshot; readonly figure: string; readonly lines: readonly string[]; readonly validity: ValidityState;
  readonly capture: React.RefObject<(() => Promise<Blob>) | null>;
}) {
  const api = useApi();
  const save = async () => {
    const view = await capture.current?.();
    if (view) saveFigure(api, run.id, figure, await captionPng(view, [...lines, `Validity: ${VALIDITY_WORDS[validity]}`]));
  };
  return <Button variant="secondary" onPress={() => void save()}>Save picture</Button>;
}

export function FramesReplay({ run, autoPlay, last, show }: Props) {
  const api = useApi();
  const list = useQuery(artifactsQuery(api, run.id, run.state));
  const artifacts = useMemo(() => (list.data ? frameArtifacts(list.data) : null), [list.data]);
  const count = artifacts?.positions.shape?.[0] ?? 0;
  const [chosen, setChosen] = useState<number | null>(null);
  const [playing, setPlaying] = useState(() => autoPlay && !still());
  const [interval, setInterval] = useState("100");
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  // A replay that starts by itself starts at the beginning; otherwise it opens on the final state.
  const index = chosen ?? (playing || count === 0 ? 0 : count - 1);
  const { cache, error, retry } = useFrames(artifacts, index, playing);
  usePlayback({ playing, index, count, loaded: new Set(cache.keys()), onSeek: setChosen,
    onPause: () => setPlaying(false), intervalMs: Number(interval) });
  const kept = useRef<{ positions: Float64Array; step: number } | null>(null);
  const current = cache.get(index);
  if (current) kept.current = current;
  const shown = kept.current;

  const stored = useStored(run, list.data);
  const speeds = stored?.speeds ?? null;
  const scalar = useMemo(() => (speeds ? speeds.values.subarray(index * speeds.atoms, (index + 1) * speeds.atoms) : null), [speeds, index]);
  const seek = (step: number) => {
    const at = stored?.steps ? Array.from(stored.steps).findLastIndex((s) => s <= step) : -1;
    if (at >= 0) { setPlaying(false); setChosen(at); }
  };

  const failed = (list.error as unknown as ApiError | null) ?? error;
  const summary = list.data?.manifest?.summary as Record<string, { value: number } | undefined> | undefined;
  const cell = [summary?.cell_x?.value ?? 0, summary?.cell_y?.value ?? 0, summary?.cell_z?.value ?? 0] as const;
  const sampler = run.action === "mc" ? "mc_nvt" : "nve";
  const dt = summary?.dt?.value ?? null;
  const label = shown ? frameLabel(sampler, shown.step, dt) : null;
  const words = label ? [label.step, label.time].filter(Boolean).join(", ") : "";
  const validity = validityOf(run);

  return show({
    data: shown ? { kind: "trajectory", positions: shown.positions, cell, ...(scalar && speeds ? { scalar, scalarName: "speed" as const, scalarRange: speeds.range } : {}) }
      : last ? { kind: "frame", frame: last } : null,
    empty: failed ? "The stored frames could not be read."
      : list.data && !artifacts ? "This run stored no frames." : "Reading the stored frames…",
    captureRef: capture,
    ...(shown ? {
      readouts: (
        <div className="live-readouts">
          <StatTile size="sm" label={sampler === "nve" ? "Step" : "Move"} value={shown.step} />
          {sampler === "nve" && dt !== null && <StatTile size="sm" label="Time" value={shown.step * dt} unit="τ" />}
        </div>
      ),
      transport: (
        <TransportBar paused={!playing}
          onPausedChange={(paused) => {
            // Play from the start when the end is on screen.
            if (!paused && index >= count - 1) setChosen(0);
            setPlaying(!paused);
          }}
          scrubber={{ value: index, max: Math.max(0, count - 1), valueText: words, onChange: (at) => { setPlaying(false); setChosen(at); } }}
          speed={{ value: interval, options: SPEEDS, onChange: setInterval }}>
          <PngButton run={run} figure={`frame-${index}`} validity={validity} capture={capture}
            lines={[words, `Cell ${cell.map((edge) => Number(edge.toPrecision(6))).join(" × ")} σ`]} />
        </TransportBar>
      ),
    } : {}),
    panel: (
      <>
        {failed && <ErrorNotice title="The stored frames could not be read" code={failed.code} traceId={failed.traceId}
          onRetry={() => { void list.refetch(); retry(); }} />}
        {run.action === "md" && stored && !speeds && <p className="live-note">Stored frames have no speeds.</p>}
        {stored?.curves && <StoredCharts action={run.action} table={stored.curves} step={shown?.step} onSeek={seek} />}
      </>
    ),
  });
}

export function RelaxReplay({ run, last, show }: Props) {
  const api = useApi();
  const client = useArtifactClient();
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const read = useQuery({
    queryKey: keys.item("materials", "relax", run.id, run.state),
    queryFn: ({ signal }) => unwrapResult(runFlow((e) => perform(api, client, e, signal), relaxFlow(run.id))),
  });
  const frame = read.data?.frame;
  const box = read.data ? cellOf(read.data.list.config as unknown as RunConfig) : null;
  const failed = read.error as ApiError | null;
  const stored = useStored(run, read.data?.list);
  return show({
    data: frame && box ? { kind: "trajectory", positions: frame.positions, cell: [box.x, box.y, box.z] }
      : last ? { kind: "frame", frame: last } : null,
    empty: failed ? "The final geometry could not be read." : read.data && !frame ? "This run stored no final geometry." : "Reading the final geometry…",
    captureRef: capture,
    ...(frame ? {
      transport: (
        <div className="ui-transport">
          <span>Final geometry</span>
          <PngButton run={run} figure="geometry" validity={validityOf(run)} capture={capture} lines={["Final geometry"]} />
        </div>
      ),
    } : {}),
    panel: (
      <>
        {failed && <ErrorNotice title="The final geometry could not be read" code={failed.code} traceId={failed.traceId}
          onRetry={() => void read.refetch()} />}
        {stored?.curves && <StoredCharts action={run.action} table={stored.curves} />}
      </>
    ),
  });
}
