import type { JobListResponse } from "@bstudio/contracts";
import { SimulationList, SimulationRow, StatusChip } from "@bstudio/ui";
import { actionWords, whenWords } from "../../features/projects/model/runWords.ts";

export type RecentRunsProps = {
  readonly jobs: JobListResponse["items"];
  /** The setup line of a run by its id, once its configuration is read. */
  readonly lines?: ReadonlyMap<string, string>;
};

export function RecentRuns(p: RecentRunsProps) {
  return (
    <SimulationList label="Recent">
      {p.jobs.map(({ attempt: a }) => (
        <SimulationRow key={a.id} name={a.projectName} href={`/${a.edition}/runs/${a.id}`} setupLine={p.lines?.get(a.id) || actionWords(a.action)}
          chip={<StatusChip state={a.state} validity={a.validity} />} when={{ iso: a.createdAt, text: whenWords(a.createdAt) }} />
      ))}
    </SimulationList>
  );
}
