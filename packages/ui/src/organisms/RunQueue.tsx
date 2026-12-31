import type { RunQueueProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { EmptyState } from "../molecules/EmptyState.tsx";
import { RunStatus } from "../molecules/RunStatus.tsx";
import "./organisms.css";

// Plain words first; an action without a name here is shown as it is.
const ACTIONS: Record<string, string> = {
  md: "Molecular dynamics", mc: "Monte Carlo", relax: "Energy minimization", analyze: "Analysis",
  scf: "Electronic structure", field: "Density and orbitals",
};

export function RunQueue(p: RunQueueProps) {
  if (p.rows.length === 0) return <EmptyState title="No runs" body="Submitted runs appear here." />;
  return (
    <div className="ui-table-wrap" tabIndex={0}>
      {/* Explicit roles: on narrow screens the rows are laid out as blocks, which would drop the table semantics. */}
      <table className="ui-table ui-queue" role="table">
        <caption className="sr-only">Runs</caption>
        <thead role="rowgroup">
          <tr role="row">
            {["Simulation", "Run", "State", "Created", "Controls"].map((h) => (
              <th key={h} scope="col" role="columnheader">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {p.rows.map((r) => (
            <tr key={r.attemptId} role="row">
              <td role="cell">{r.projectName}</td>
              <td role="cell">
                {ACTIONS[r.action] ?? r.action}
              </td>
              <td role="cell">
                <RunStatus state={r.state} phase={null} progress={r.progress} />
              </td>
              <td role="cell">
                <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
              </td>
              <td role="cell">
                <div className="ui-row">
                  <Button variant="secondary" size="sm" onPress={() => p.onOpen(r.attemptId)}>
                    Open
                  </Button>
                  {r.canCancel && (
                    <Button variant="danger" size="sm" onPress={() => p.onCancel(r.attemptId)}>
                      Stop
                    </Button>
                  )}
                  {r.canRetry && (
                    <Button variant="secondary" size="sm" onPress={() => p.onRetry(r.attemptId)}>
                      Run again
                    </Button>
                  )}
                  {r.canResume && (
                    <Button variant="secondary" size="sm" onPress={() => p.onResume(r.attemptId)}>
                      Continue
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
