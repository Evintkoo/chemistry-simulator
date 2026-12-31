import type { RunQueueProps } from "@bstudio/contracts";
import { Button, RunStatus, StatTile } from "@bstudio/ui";
import { actionWords, whenWords, type KeyResult } from "../../features/projects/model/runWords.ts";
import "./projects.css";

type Props = Pick<RunQueueProps, "rows" | "onOpen" | "onCancel" | "onRetry" | "onResume"> & {
  readonly results: ReadonlyMap<string, readonly KeyResult[]>;
};

/** Each run: what it was, how it went, what came out, and what you can do next. */
export function RunCards(p: Props) {
  return (
    <ul className="run-cards">
      {p.rows.map((r) => {
        const results = p.results.get(r.attemptId) ?? [];
        return (
          <li key={r.attemptId} className="run-card">
            <header>
              <h3>{actionWords(r.action)}</h3>
              <RunStatus state={r.state} phase={null} progress={r.progress} />
            </header>
            <time dateTime={r.createdAt}>{whenWords(r.createdAt)}</time>
            {results.length > 0 && (
              <div className="ui-stats">
                {results.map((k) => (
                  <StatTile key={k.label} size="sm" label={k.label} value={k.value} unit={k.unit} precision={5} />
                ))}
              </div>
            )}
            <footer>
              <Button variant="secondary" size="sm" onPress={() => p.onOpen(r.attemptId)}>
                Open
              </Button>
              {r.canCancel && (
                <Button variant="danger" size="sm" onPress={() => p.onCancel(r.attemptId)}>
                  Stop
                </Button>
              )}
              {r.canRetry && (
                <Button variant="ghost" size="sm" onPress={() => p.onRetry(r.attemptId)}>
                  Run again
                </Button>
              )}
              {r.canResume && (
                <Button variant="secondary" size="sm" onPress={() => p.onResume(r.attemptId)}>
                  Continue
                </Button>
              )}
            </footer>
          </li>
        );
      })}
    </ul>
  );
}
