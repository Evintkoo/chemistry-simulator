// A run while it is calculating: the newest frame, its numbers over it, live charts under it and the transport.
import { useMemo, type ReactNode } from "react";
import { Button, Panel, StatTile, TransportBar } from "@bstudio/ui";
import type { StageData } from "@bstudio/ui-science";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { CHARTS } from "../model/chartSpecs.ts";
import { driftWords, seeing } from "../model/explain.ts";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import type { LiveRun } from "../application/useLiveRun.ts";
import { historyTable, progressTiles, tiles } from "../model/liveData.ts";
import type { StagePhase } from "../model/runStage.ts";
import { speedChoices, speedWords } from "../model/transport.ts";
import { reducedUnits } from "../model/units.ts";
import { LiveChart } from "./LiveChart.tsx";
import { RunStage, type StageParts } from "./RunStage.tsx";
import { WaitingPanel } from "./WaitingPanel.tsx";
import "./live.css";

const BADGE: Record<StagePhase, string> = {
  queued: "Queued", starting: "Starting", working: "Running", live: "Live preview", paused: "Live preview, paused", ending: "Storing the results",
  replay: "", failed: "",
};

const WAITING: Record<StagePhase, string> = {
  queued: "Waiting for a free slot. The run starts by itself.",
  starting: "Starting the calculation…",
  working: "Running without a live picture. The results appear when it ends.",
  live: "", paused: "", replay: "", failed: "",
  ending: "Storing the results…",
};

type Props = {
  readonly label: string;
  readonly snapshot: AttemptSnapshot;
  readonly phase: StagePhase;
  readonly live: LiveRun;
  readonly monitor: MonitorProps;
  /** The starting structure, shown until the first picture arrives. */
  readonly start?: StageData | null;
  /** What a queued run waits for, with its panel's actions. */
  readonly queue?: Parameters<typeof WaitingPanel>[0] | undefined;
  onCancel(): void;
  /** Where the parts go; by default this draws its own stage. */
  readonly show?: ((parts: StageParts) => ReactNode) | undefined;
};

export function LiveStage({ label, snapshot, phase, live, monitor, start = null, queue, onCancel, show }: Props) {
  const { frame, history, control } = live;
  const newest = history.frames.at(-1);
  // Nothing runs yet, so there is nothing to pace.
  const queued = phase === "queued";
  const paced = live.pictured === true && !queued;
  const shown = newest ? tiles(newest) : progressTiles(snapshot.action, snapshot.progress);
  const readouts = shown.length > 0 && (
    <div className="live-readouts">
      {shown.map((t) => (
        <div key={t.id} data-tile={t.id}>
          <StatTile size="sm" label={t.label} value={t.value} {...(t.id === "step" ? { precision: 9 } : {})} {...(t.unit ? { unit: t.unit } : {})} />
        </div>
      ))}
    </div>
  );
  const done = newest?.total ? newest.step / newest.total
    : snapshot.progress?.total ? snapshot.progress.step / snapshot.progress.total : null;
  const charts = (CHARTS[snapshot.action] ?? []).map((c) => ({ ...c, series: historyTable(history, c.ids).y }));
  const unreachable = live.watch === "failed" && !frame;
  const data = useMemo(() => (frame ? { kind: "frame" as const, frame } : start), [frame, start]);
  const word = live.watch === "reconnecting" ? "Reconnecting…" : live.watch === "ended" ? BADGE.ending : BADGE[phase];
  const parts: StageParts = {
      data,
      empty: unreachable ? WAITING.working : WAITING[phase],
      readouts,
      // The one place that says what the run is doing.
      badge: (
        <span className="live-badge" role="status" data-state={snapshot.state}>
          <span className="live-dot" aria-hidden="true" />
          {word}
        </span>
      ),
      transport: (
        <><TransportBar paused={control.paused} {...(queued ? {} : { progress: done })}
          {...(paced ? {
            onPausedChange: (paused: boolean) => live.send({ type: paused ? "pause" : "resume" }),
            speed: {
              value: String(control.stepsPerSecond),
              options: speedChoices(snapshot.action).map((c) => ({ value: String(c.value), label: c.label })),
              onChange: (value: string) => live.send({ type: "speed", stepsPerSecond: Number(value) }),
            },
          } : {})}>
          {monitor.canCancel && <Button variant="danger" onPress={onCancel}>Stop</Button>}
        </TransportBar>
        {paced && <p className="live-speed">{speedWords(snapshot.action, control.stepsPerSecond)}</p>}</>
      ),
      results: queued && queue ? <WaitingPanel {...queue} /> : phase === "working" ? (
        <Panel title="Progress">
          <p>This run has no live picture. The bar under the stage shows how far it is; the results appear when it ends.</p>
          {monitor.denyReason !== null && <p className="live-note">{monitor.denyReason}</p>}
        </Panel>
      ) : (
        // Where the verdict and the numbers will stand, so that the charts do not move when the run ends.
        <>
          <Panel title="Result">
            <p>The verdict comes when the run ends and its results are stored.</p>
            {paced && <p className="live-note">What you see now is a preview.</p>}
          </Panel>
          <Panel title="Key numbers">
            <p>Means and their errors are worked out from the stored run.</p>
          </Panel>
        </>
      ),
      panel: phase === "working" || (queued && queue) ? null : (
        <>
          <Panel title="Charts">
            {history.frames.length === 0 ? <p>The curves start with the first picture.</p> : (
              <div className="live-charts">
                {charts.map((c, i) => (
                  <LiveChart key={c.title} title={c.title} unit={c.unit} series={c.series} scale={c.scale}
                    note={i === 0 ? driftWords(history) : null} />
                ))}
              </div>
            )}
            {monitor.denyReason !== null && <p className="live-note">{monitor.denyReason}</p>}
          </Panel>
          <Panel title="What you are seeing">
            <p>{seeing(snapshot.action, history)}</p>
          </Panel>
          {snapshot.edition === "materials" && <p className="live-note">{reducedUnits(snapshot.action)}</p>}
        </>
      ),
  };
  return show ? show(parts) : <RunStage label={label} parts={parts} />;
}
