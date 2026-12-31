// Beside an ended run: is it good, what to do next, and the numbers it is read for.
import type { AttemptSnapshot, MetricValueProps } from "@bstudio/contracts";
import { Button, Panel, StatTile, ValidityBadge } from "@bstudio/ui";
import { arrangeSummary, withErrors } from "../../results/model/summary.ts";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import { verdictOf } from "../model/runStage.ts";

const MOST = 6;

export function VerdictPanel({ snapshot, monitor, onRetry, onAgain, onResume, onSettings, onCompare, withSetup = false }: {
  readonly snapshot: AttemptSnapshot; readonly monitor: MonitorProps; onRetry(): void;
  /** Submits the recipe of a succeeded run as a new job. */
  onAgain(): void; onResume(): void; onSettings(): void;
  /** The setup is beside the stage, so running again and changing settings are done there. */
  readonly withSetup?: boolean;
  /** Absent where there is nothing to compare from. */
  onCompare?: (() => void) | undefined;
}) {
  const verdict = verdictOf(snapshot.state, snapshot.validity, snapshot.errorCode);
  return (
    <Panel title="Result">
      <ValidityBadge status={verdict.validity} />
      <p role="status"><strong>{verdict.title}.</strong> {verdict.next}</p>
      <div className="ui-row">
        {monitor.canResume && <Button variant="primary" onPress={onResume}>Continue</Button>}
        {!withSetup && monitor.canRetry && <Button variant={monitor.canResume ? "secondary" : "primary"} onPress={onRetry}>Retry</Button>}
        {!withSetup && snapshot.state === "succeeded" && monitor.denyReason === null && <Button variant="primary" onPress={onAgain}>Run again</Button>}
        {!withSetup && snapshot.action !== "analyze" && snapshot.action !== "field" && <Button variant="secondary" onPress={onSettings}>Change settings</Button>}
        {onCompare && snapshot.validity === "accepted" && <Button variant="secondary" onPress={onCompare}>Compare</Button>}
      </div>
    </Panel>
  );
}

export function KeyNumbers({ rows }: { readonly rows: readonly MetricValueProps[] }) {
  const main = withErrors(arrangeSummary(rows).main).slice(0, MOST);
  if (main.length === 0) return null;
  return (
    <Panel title="Key numbers">
      <div className="live-numbers">
        {main.map((r) => (
          <StatTile key={r.name} size="sm" label={r.label} value={r.value} unit={r.unit} {...(r.hint ? { hint: r.hint } : {})} />
        ))}
      </div>
    </Panel>
  );
}
