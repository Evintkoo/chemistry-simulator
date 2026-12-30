// A run while it is calculating: the newest frame, its numbers over it, live charts beside it and the transport.
import { Button, Panel, StatTile, TransportBar } from "@bstudio/ui";
import type { AttemptSnapshot } from "@bstudio/contracts";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import type { LiveRun } from "../application/useLiveRun.ts";
import { historyTable, tiles } from "../model/liveData.ts";
import type { StagePhase } from "../model/runStage.ts";
import { speedChoices, speedWords } from "../model/transport.ts";
import { RunStage } from "./RunStage.tsx";
import { Sparkline } from "./Sparkline.tsx";
import "./live.css";

const CHARTS: Record<string, readonly string[]> = {
  md: ["total", "temperature", "potential"],
  mc: ["potential", "temperature", "acceptance"],
  relax: ["potential", "max_force"],
  scf: ["e_total", "delta_e", "residual"],
};

const WAITING: Record<StagePhase, string> = {
  queued: "Waiting for a free slot. The run starts by itself.",
  starting: "Starting the calculation…",
  live: "", paused: "", replay: "", failed: "",
  ending: "Storing the results…",
};

type Props = {
  readonly label: string;
  readonly snapshot: AttemptSnapshot;
  readonly phase: StagePhase;
  readonly live: LiveRun;
  readonly monitor: MonitorProps;
  onCancel(): void;
};

export function LiveStage({ label, snapshot, phase, live, monitor, onCancel }: Props) {
  const { frame, history, control } = live;
  const newest = history.frames.at(-1);
  const readouts = newest && (
    <div className="live-readouts">
      {tiles(newest).map((t) => <StatTile key={t.id} size="sm" label={t.label} value={t.value} {...(t.unit ? { unit: t.unit } : {})} />)}
    </div>
  );
  const table = historyTable(history, CHARTS[snapshot.action] ?? []);
  const noPicture = live.watch === "ended" || live.watch === "failed";
  return (
    <RunStage label={label} parts={{
      data: frame ? { kind: "frame", frame } : null,
      empty: noPicture && !frame ? "Running without a live picture. The results appear when it ends." : WAITING[phase],
      readouts,
      badge: (
        <span className="live-badge" role="status">
          <span className="live-dot" aria-hidden="true" />
          {live.watch === "reconnecting" ? "Reconnecting…" : phase === "paused" ? "Live preview, paused" : "Live preview"}
        </span>
      ),
      transport: (
        <TransportBar paused={control.paused} onPausedChange={(paused) => live.send({ type: paused ? "pause" : "resume" })}
          speed={{
            value: String(control.stepsPerSecond),
            options: speedChoices(snapshot.action).map((c) => ({ value: String(c.value), label: c.label })),
            onChange: (value) => live.send({ type: "speed", stepsPerSecond: Number(value) }),
          }}
          progress={newest && newest.total ? newest.step / newest.total : null}>
          {monitor.canCancel && <Button variant="danger" onPress={onCancel}>Cancel</Button>}
        </TransportBar>
      ),
      panel: (
        <>
          <Panel title="Live charts">
            {history.frames.length === 0 ? <p>The curves start with the first picture.</p>
              : table.y.map((c) => <Sparkline key={c.id} label={c.label} unit={c.unit} values={c.values as (number | null)[]} />)}
            <p className="ui-muted">{speedWords(snapshot.action, control.stepsPerSecond)}. A preview: only stored results get a verdict.</p>
            {monitor.denyReason !== null && <p className="ui-muted">{monitor.denyReason}</p>}
          </Panel>
        </>
      ),
    }} />
  );
}
