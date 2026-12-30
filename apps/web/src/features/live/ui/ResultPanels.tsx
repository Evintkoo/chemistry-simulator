// Beside an ended run: is it good, what to do next, and the numbers it is read for.
import type { AttemptSnapshot, MetricValueProps } from "@bstudio/contracts";
import { Button, Panel, StatTile, ValidityBadge } from "@bstudio/ui";
import { arrangeSummary, withErrors } from "../../results/model/summary.ts";
import type { MonitorProps } from "../../results/model/viewModels.ts";
import { verdictOf } from "../model/runStage.ts";

const MOST = 6;

export function VerdictPanel({ snapshot, monitor, onRetry, onResume }: {
  readonly snapshot: AttemptSnapshot; readonly monitor: MonitorProps; onRetry(): void; onResume(): void;
}) {
  const verdict = verdictOf(snapshot.state, snapshot.validity, snapshot.errorCode);
  return (
    <Panel title="Result">
      <ValidityBadge status={verdict.validity} />
      <p><strong>{verdict.title}.</strong> {verdict.next}</p>
      {(monitor.canRetry || monitor.canResume) && (
        <div className="ui-row">
          {monitor.canResume && <Button variant="primary" onPress={onResume}>Resume</Button>}
          {monitor.canRetry && (
            <Button variant="secondary" onPress={onRetry}>{snapshot.state === "succeeded" ? "Run again" : "Retry"}</Button>
          )}
        </div>
      )}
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
