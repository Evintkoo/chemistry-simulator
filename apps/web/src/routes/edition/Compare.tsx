import { useEffect, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import type { Edition } from "@bstudio/contracts";
import { CompareTemplate } from "@bstudio/ui";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteError } from "../../app/errors.tsx";
import { useApi } from "../../app/providers.tsx";
import { useComparison } from "../../features/comparison/api/queries.ts";
import { allDifferences, runNames } from "../../features/comparison/model/names.ts";
import { canCompare, toggleRun } from "../../features/comparison/model/viewModels.ts";
import { CompareBoard } from "../../features/comparison/ui/CompareBoard.tsx";
import { SetupOfRun } from "../../features/comparison/ui/SetupOfRun.tsx";
import { useExport } from "../../features/export/api/queries.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { runFilesQuery } from "../../features/projects/api/queries.ts";
import { whenWords } from "../../features/projects/model/runWords.ts";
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
  const exporter = useExport(api, [...runs].sort().join(","));
  const jobs = useRunPages(api, { edition });
  const [allow, setAllow] = useState(false);
  // A link can name runs that are older than the first page: read on until they are listed.
  const unlisted = jobs.jobs !== null && runs.some((id) => !jobs.jobs!.items.some((j) => j.attempt.id === id));
  useEffect(() => {
    if (unlisted && !jobs.reading) jobs.older?.();
  }, [unlisted, jobs.reading, jobs.jobs?.items.length]);
  // The server compares accepted runs only: any other chosen run is named here instead of being sent.
  const unfit = runs.flatMap((id) => {
    const a = jobs.jobs?.items.find((j) => j.attempt.id === id)?.attempt;
    if (!a || (a.state === "succeeded" && a.validity === "accepted")) return [];
    const why = ["queued", "starting", "running", "cancelling", "finalizing"].includes(a.state)
      ? "its run has not finished" : "its run did not pass every check";
    return [`${a.projectName} cannot be compared: ${why}.`];
  });
  // Two runs or more are compared at once; there is no button to press.
  const chosen = runs.join(",");
  const ready = jobs.jobs !== null && !unlisted && unfit.length === 0 && canCompare(runs);
  useEffect(() => {
    if (ready) void comparison.compare([...runs], allow);
    else comparison.clear();
  }, [chosen, allow, ready]);

  const candidates = jobs.jobs?.items.filter(({ attempt: a }) => (a.state === "succeeded" && a.validity === "accepted") || runs.includes(a.id)).map(({ attempt: a }) => ({
    id: a.id, simulation: a.projectName, line: whenWords(a.createdAt),
  })) ?? null;
  // A reply for another selection is not this one's.
  const result = comparison.result && comparison.result.series.map((s) => s.attemptId).sort().join(",") === [...runs].sort().join(",")
    ? comparison.result : null;
  const issues = comparison.error?.issues ?? [];
  const refused = issues.map((i) => i.message);
  // Only what changes the model can be allowed.
  const allowable = issues.length > 0 && issues.every((i) => /^\/(model|basis|method)/.test(i.path));
  const error = jobs.error ?? (refused.length === 0 ? comparison.error : null);
  const ordered = result ? result.series.map((s) => s.attemptId) : runs;
  const files = useQueries({ queries: ordered.map((id) => runFilesQuery(api, { id, edition })) });
  const differences = result ? allDifferences(result.differences, files.map((f) => f.data?.config)) : [];
  const names = runNames(ordered.length, differences);
  return (
    <CompareTemplate heading="Compare">
      {error && <RouteError error={error} />}
      {exporter.error && <RouteError error={exporter.error} />}
      <CompareBoard candidates={candidates} chosen={ordered} names={names} result={result} refused={refused} allowable={allowable} unfit={unfit}
        compared={files.every((f) => f.data) ? "yes" : files.some((f) => f.error) ? "failed" : "reading"}
        differences={differences} setupOf={(id) => <SetupOfRun id={id} edition={edition} />}
        extra={result ? module?.compareContent(result, names) : null}
        exportLink={exporter.href ? <a href={exporter.href}>Download the export</a>
          : exporter.status === "failed" ? <span role="alert">The export failed. Try again.</span>
          : exporter.status !== "idle" ? <span role="status">Preparing the export</span> : null}
        onOlder={jobs.older} onToggle={(id) => { setAllow(false); onRuns(toggleRun(runs, id)); }}
        onAnyway={() => setAllow(true)} onExport={() => void exporter.start([...runs])} />
    </CompareTemplate>
  );
}
