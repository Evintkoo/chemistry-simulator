import type { JobListResponse } from "@bstudio/contracts";
import { SimulationList, SimulationRow, StatusChip } from "@bstudio/ui";
import { actionWords, whenWords } from "../../features/projects/model/runWords.ts";

export function RecentRuns(p: { readonly jobs: JobListResponse["items"] }) {
  return (
    <SimulationList label="Recent">
      {p.jobs.map(({ attempt: a }) => (
        <SimulationRow key={a.id} name={a.projectName} href={`/${a.edition}/runs/${a.id}`} setupLine={actionWords(a.action)}
          chip={<StatusChip state={a.state} validity={a.validity} />} when={{ iso: a.createdAt, text: whenWords(a.createdAt) }} />
      ))}
    </SimulationList>
  );
}
