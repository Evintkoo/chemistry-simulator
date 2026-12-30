import type { AttemptSnapshot } from "@bstudio/contracts";
import { RunStatus, StatTile } from "@bstudio/ui";
import { actionWords, type KeyResult } from "../../features/projects/model/runWords.ts";

/** A project card's last run: what it was, how it went, and its first number. */
export function LastRun({ attempt, result }: { readonly attempt: AttemptSnapshot; readonly result: KeyResult | undefined }) {
  return (
    <>
      <span className="ui-row">
        <RunStatus state={attempt.state} phase={null} progress={null} />
        <span>{actionWords(attempt.action)}</span>
      </span>
      {result && <StatTile size="sm" label={result.label} value={result.value} unit={result.unit} precision={5} />}
    </>
  );
}
