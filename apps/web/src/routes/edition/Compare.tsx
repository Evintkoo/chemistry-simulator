import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ComparePanelProps, ComparisonResponse, Edition } from "@bstudio/contracts";
import { Button, Checkbox, ComparePanel, CompareTemplate, MetricValue, Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import type { EditionModule } from "../../app/editionRegistry.ts";
import { RouteEmpty, RouteError } from "../../app/errors.tsx";
import { useApi } from "../../app/providers.tsx";
import { useComparison } from "../../features/comparison/api/queries.ts";
import { canCompare, toggleRun } from "../../features/comparison/model/viewModels.ts";
import { jobsQuery } from "../../features/jobs/api/queries.ts";
import { validityOf } from "../../features/results/model/viewModels.ts";

export type CompareViewProps = {
  readonly candidates: ComparePanelProps["candidates"] | null;
  readonly result: ComparisonResponse | null;
  readonly error: ApiError | null;
  readonly extra: React.ReactNode;
  onToggle(id: string): void;
  onCompare(allowModelDifference: boolean): void;
};

export function CompareView(p: CompareViewProps) {
  const [allow, setAllow] = useState(false);
  const issues = p.error?.issues.map((i) => ({ code: i.code, message: i.message })) ?? [];
  const selected = p.candidates?.filter((c) => c.selected).map((c) => c.id) ?? [];
  return (
    <CompareTemplate heading="Compare runs">
      {p.candidates === null ? <Spinner label="Loading" /> : null}
      {p.candidates?.length === 0 ? <RouteEmpty title="No runs to compare" body="Finished runs of this edition appear here." /> : null}
      {p.error && issues.length === 0 ? <RouteError error={p.error} /> : null}
      <ComparePanel candidates={p.candidates ?? []} incompatible={issues} onToggle={p.onToggle}
        onCompare={() => { if (canCompare(selected)) p.onCompare(allow); }}>
        {p.result ? (
          <>
            {p.result.series.map((s) => (
              <section key={s.attemptId} aria-label={`Run ${s.attemptId}`}>
                <h2>Run {s.attemptId}</h2>
                {Object.entries(s.summary).map(([label, { value, units }]) => (
                  <MetricValue key={label} label={label} value={value} unit={units}
                    status={p.candidates?.find((c) => c.id === s.attemptId)?.validity ?? "unavailable"} />
                ))}
              </section>
            ))}
            <h2>Differences</h2>
            {p.result.differences.length === 0 ? <p>None.</p> : (
              <ul>{p.result.differences.map((d) => <li key={d.path}>{d.path}: {d.values.map((v) => JSON.stringify(v)).join(", ")}</li>)}</ul>
            )}
            {p.extra}
          </>
        ) : null}
      </ComparePanel>
      <Checkbox id="allow-model-differences" label="Allow model differences" checked={allow} onChange={setAllow} />
      {canCompare(selected) ? null : <p>Select 2 to 16 runs.</p>}
      {issues.length > 0 ? <Button variant="secondary" onPress={() => p.onCompare(allow)}>Compare again</Button> : null}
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
  const jobs = useQuery(jobsQuery(api, { edition }));
  const candidates = jobs.data?.items.map(({ attempt: a }) => ({
    id: a.id, label: `${a.projectName}: ${a.action}, ${a.createdAt}`, validity: validityOf(a), selected: runs.includes(a.id),
  })) ?? null;
  return (
    <CompareView candidates={candidates} result={comparison.result}
      error={comparison.error ?? (jobs.error as ApiError | null)}
      extra={comparison.result ? module?.compareContent(comparison.result) : null}
      onToggle={(id) => { comparison.clear(); onRuns(toggleRun(runs, id)); }}
      onCompare={(allow) => void comparison.compare([...runs], allow)} />
  );
}
