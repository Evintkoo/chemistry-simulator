import { useEffect, useState } from "react";
import type { Edition } from "@bstudio/contracts";
import { CompareTemplate } from "@bstudio/ui";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteError } from "../../app/errors.tsx";
import { useApi } from "../../app/providers.tsx";
import { useComparison } from "../../features/comparison/api/queries.ts";
import { runNames } from "../../features/comparison/model/names.ts";
import { canCompare, toggleRun } from "../../features/comparison/model/viewModels.ts";
import { CompareBoard } from "../../features/comparison/ui/CompareBoard.tsx";
import { useExport } from "../../features/export/api/queries.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { actionWords, whenWords } from "../../features/projects/model/runWords.ts";
import "./run.css";

type Props = {
  readonly edition: Edition;
  readonly runs: readonly string[];
  readonly module: EditionModule | undefined;
  onRuns(runs: string[]): void;
};

export function CompareRoute({ edition, runs, module, onRuns }: Props) {
  const api = useApi();
  const comparison = useComparison(api);
  const exporter = useExport(api);
  const jobs = useRunPages(api, { edition });
  const [allow, setAllow] = useState(false);
  // A link can name runs that are older than the first page: read on until they are listed.
  const unlisted = jobs.jobs !== null && runs.some((id) => !jobs.jobs!.items.some((j) => j.attempt.id === id));
  useEffect(() => {
    if (unlisted && !jobs.reading) jobs.older?.();
  }, [unlisted, jobs.reading, jobs.jobs?.items.length]);
  // Two runs or more are compared at once; there is no button to press.
  const chosen = runs.join(",");
  useEffect(() => {
    if (canCompare(runs)) void comparison.compare([...runs], allow);
    else comparison.clear();
  }, [chosen, allow]);

  const candidates = jobs.jobs?.items.filter(({ attempt: a }) => a.state === "succeeded" || runs.includes(a.id)).map(({ attempt: a }) => ({
    id: a.id, simulation: a.projectName, line: `${actionWords(a.action)}, ${whenWords(a.createdAt)}`,
  })) ?? null;
  // A reply for another selection is not this one's.
  const result = comparison.result && comparison.result.series.map((s) => s.attemptId).sort().join(",") === [...runs].sort().join(",")
    ? comparison.result : null;
  const refused = comparison.error?.issues.map((i) => i.message) ?? [];
  const error = jobs.error ?? (refused.length === 0 ? comparison.error : null);
  const ordered = result ? result.series.map((s) => s.attemptId) : runs;
  const names = runNames(ordered.length, result?.differences ?? []);
  return (
    <CompareTemplate heading="Compare">
      {error && <RouteError error={error} />}
      {exporter.error && <RouteError error={exporter.error} />}
      <CompareBoard candidates={candidates} chosen={ordered} names={names} result={result} refused={refused}
        extra={result ? module?.compareContent(result, names) : null}
        exportLink={exporter.href ? <a href={exporter.href}>Download the export</a>
          : exporter.status ? <span role="status">Preparing the export</span> : null}
        onOlder={jobs.older} onToggle={(id) => { setAllow(false); onRuns(toggleRun(runs, id)); }}
        onAnyway={() => setAllow(true)} onExport={() => void exporter.start([...runs])} />
    </CompareTemplate>
  );
}
