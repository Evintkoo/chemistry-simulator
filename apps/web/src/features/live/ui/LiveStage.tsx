// A run while it is calculating: the newest frame, its numbers over it, live charts beside it and the transport.
import { Button, Panel, StatTile, TransportBar } from "@bstudio/ui";
import type { AttemptSnapshot } from "@bstudio/contracts";
import type { Scale } from "../model/charts.ts";
import { driftWords, seeing } from "../model/explain.ts";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import type { LiveRun } from "../application/useLiveRun.ts";
import { historyTable, tiles } from "../model/liveData.ts";
import type { StagePhase } from "../model/runStage.ts";
import { speedChoices, speedWords } from "../model/transport.ts";
import { REDUCED_UNITS } from "../model/units.ts";
import { LiveChart } from "./LiveChart.tsx";
import { RunStage } from "./RunStage.tsx";
import "./live.css";

type Chart = { readonly title: string; readonly unit: string; readonly ids: readonly string[]; readonly scale: Scale };
const chart = (title: string, unit: string, scale: Scale, ...ids: string[]): Chart => ({ title, unit, ids, scale });

// The energies of one run share an axis, so that a level total is seen as level while its parts move.
const CHARTS: Record<string, readonly Chart[]> = {
  md: [chart("Energy", "epsilon", "shared", "total", "potential", "kinetic"), chart("Temperature", "epsilon/k_B", "zero", "temperature")],
  mc: [chart("Potential energy", "epsilon", "shared", "potential"), chart("Temperature", "epsilon/k_B", "zero", "temperature"),
    chart("Share of moves accepted", "", "zero", "acceptance")],
  relax: [chart("Potential energy", "epsilon", "shared", "potential"), chart("Largest force", "epsilon/sigma", "log", "max_force")],
  scf: [chart("Total energy", "hartree", "shared", "e_total"), chart("Distance from a settled answer", "", "log", "delta_e", "residual")],
};

const BADGE: Record<StagePhase, string> = {
  queued: "Queued", starting: "Starting", live: "Live preview", paused: "Live preview, paused", ending: "Storing the results",
  replay: "", failed: "",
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
  const charts = (CHARTS[snapshot.action] ?? []).map((c) => ({ ...c, series: historyTable(history, c.ids).y }));
  const noPicture = live.watch === "ended" || live.watch === "failed";
  return (
    <RunStage label={label} parts={{
      data: frame ? { kind: "frame", frame } : null,
      empty: noPicture && !frame ? "Running without a live picture. The results appear when it ends." : WAITING[phase],
      readouts,
      // The one place that says what the run is doing.
      badge: (
        <span className="live-badge" role="status">
          <span className="live-dot" aria-hidden="true" />
          {live.watch === "reconnecting" ? "Reconnecting…" : BADGE[phase]}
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
              : charts.map((c, i) => (
                <LiveChart key={c.title} title={c.title} unit={c.unit} series={c.series} scale={c.scale}
                  note={i === 0 ? driftWords(history) : null} />
              ))}
            <p className="live-note">{speedWords(snapshot.action, control.stepsPerSecond)}. A preview: only stored results get a verdict.</p>
            {monitor.denyReason !== null && <p className="live-note">{monitor.denyReason}</p>}
          </Panel>
          <Panel title="What you are seeing">
            <p>{seeing(snapshot.action, history)}</p>
            {snapshot.edition === "materials" && <p className="live-note">{REDUCED_UNITS}</p>}
          </Panel>
        </>
      ),
    }} />
  );
}
