import { useEffect, useState } from "react";
import type { ComparePanelProps, ComparisonResponse, Edition } from "@bstudio/contracts";
import { Button, Checkbox, ComparePanel, CompareTemplate, MetricValue, Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { unitText } from "../../app/units.ts";
import { actionWords, whenWords } from "../../features/projects/model/runWords.ts";
import "./run.css";
import { RouteEmpty, RouteError } from "../../app/errors.tsx";
import { useApi } from "../../app/providers.tsx";
import { useComparison } from "../../features/comparison/api/queries.ts";
import { canCompare, toggleRun } from "../../features/comparison/model/viewModels.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { summaryLabel } from "../../features/results/model/summary.ts";
import { validityOf } from "../../features/results/model/viewModels.ts";

export type CompareViewProps = {
  readonly candidates: ComparePanelProps["candidates"] | null;
  readonly result: ComparisonResponse | null;
  readonly error: ApiError | null;
  readonly extra: React.ReactNode;
  /** Reads older runs; absent or null when every run is listed. */
  readonly onOlder?: (() => void) | null;
  onToggle(id: string): void;
  onCompare(allowModelDifference: boolean): void;
};

export function CompareView(p: CompareViewProps) {
  const [allow, setAllow] = useState(false);
  const issues = p.error?.issues.map((i) => ({ code: i.code, message: i.message })) ?? [];
  const selected = p.candidates?.filter((c) => c.selected).map((c) => c.id) ?? [];
  const named = (id: string) => p.candidates?.find((c) => c.id === id)?.label ?? `Run ${id}`;
  return (
    <CompareTemplate heading="Compare runs">
      {p.candidates === null ? <Spinner label="Loading" /> : null}
      {p.candidates?.length === 0 ? <RouteEmpty title="No runs to compare" body="Finished runs of this edition appear here." /> : null}
      {p.error && issues.length === 0 ? <RouteError error={p.error} /> : null}
      <ComparePanel candidates={p.candidates ?? []} incompatible={issues} onToggle={p.onToggle}
        onCompare={() => { if (canCompare(selected)) p.onCompare(allow); }}>
        {p.result ? (
          <>
            <div className="compare-runs">
              {p.result.series.map((s) => (
                <section key={s.attemptId} aria-label={`Run ${s.attemptId}`} className="ui-card ui-stack">
                  <h2>{named(s.attemptId)}</h2>
                  {Object.entries(s.summary).map(([label, { value, units }]) => (
                    <MetricValue key={label} label={summaryLabel(label)} value={value} unit={unitText(units)}
                      status={p.candidates?.find((c) => c.id === s.attemptId)?.validity ?? "unavailable"} />
                  ))}
                </section>
              ))}
            </div>
            <h2>Differences</h2>
            {p.result.differences.length === 0 ? <p>None.</p> : (
              <ul>{p.result.differences.map((d) => <li key={d.path}>{d.path}: {d.values.map((v, i) => `${named(p.result!.series[i]!.attemptId)}: ${JSON.stringify(v)}`).join(", ")}</li>)}</ul>
            )}
            {p.extra}
          </>
        ) : null}
      </ComparePanel>
      {p.onOlder ? <Button variant="secondary" onPress={p.onOlder}>Show older runs</Button> : null}
      <Checkbox id="allow-model-differences" label="Allow model differences" checked={allow} onChange={setAllow} />
      <p>Select 2 to 16 runs.</p>
    </CompareTemplate>
  );
}

type Props = {
  readonly edition: Edition;
  readonly runs: readonly string[];
  readonly module: EditionModule | undefined;
  onRuns(runs: string[]): void;
};

export function CompareRoute({ edition, runs, module, onRuns }: Props) {
  const api = useApi();
  const comparison = useComparison(api);
  const jobs = useRunPages(api, { edition });
  // A link can name runs that are older than the first page: read on until they are listed.
  const unlisted = jobs.jobs !== null && runs.some((id) => !jobs.jobs!.items.some((j) => j.attempt.id === id));
  useEffect(() => {
    if (unlisted && !jobs.reading) jobs.older?.();
  }, [unlisted, jobs.reading, jobs.jobs?.items.length]);
  const candidates = jobs.jobs?.items.map(({ attempt: a }) => ({
    id: a.id, label: `${a.projectName}: ${actionWords(a.action).toLowerCase()}, ${whenWords(a.createdAt)}`, validity: validityOf(a), selected: runs.includes(a.id),
  })) ?? null;
  return (
    <CompareView candidates={candidates} result={comparison.result}
      error={comparison.error ?? jobs.error} onOlder={jobs.older}
      extra={comparison.result ? module?.compareContent(comparison.result) : null}
      onToggle={(id) => { comparison.clear(); onRuns(toggleRun(runs, id)); }}
      onCompare={(allow) => void comparison.compare([...runs], allow)} />
  );
}
