import type { RunQueueProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { EmptyState } from "../molecules/EmptyState.tsx";
import { RunStatus } from "../molecules/RunStatus.tsx";
import "./organisms.css";

export function RunQueue(p: RunQueueProps) {
  if (p.rows.length === 0) return <EmptyState title="No runs" body="Submitted runs appear here." />;
  return (
    <div className="ui-table-wrap" tabIndex={0}>
      <table className="ui-table">
        <caption className="sr-only">Runs</caption>
        <thead>
          <tr>
            {["Project", "Action", "Status", "Created", "Controls"].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {p.rows.map((r) => (
            <tr key={r.attemptId}>
              <td>{r.projectName}</td>
              <td>
                {r.edition} {r.action}
              </td>
              <td>
                <RunStatus state={r.state} phase={null} progress={r.progress} />
              </td>
              <td>
                <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
              </td>
              <td>
                <div className="ui-row">
                  <Button variant="secondary" size="sm" onPress={() => p.onOpen(r.attemptId)}>
                    Open
                  </Button>
                  {r.canCancel && (
                    <Button variant="danger" size="sm" onPress={() => p.onCancel(r.attemptId)}>
                      Cancel
                    </Button>
                  )}
                  {r.canRetry && (
                    <Button variant="secondary" size="sm" onPress={() => p.onRetry(r.attemptId)}>
                      Retry
                    </Button>
                  )}
                  {r.canResume && (
                    <Button variant="secondary" size="sm" onPress={() => p.onResume(r.attemptId)}>
                      Resume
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
