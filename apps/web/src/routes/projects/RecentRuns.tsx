import type { JobListResponse } from "@bstudio/contracts";
import { Link, RunStatus } from "@bstudio/ui";
import { actionWords, whenWords } from "../../features/projects/model/runWords.ts";
import "./projects.css";

export function RecentRuns(p: { readonly jobs: JobListResponse["items"] }) {
  return (
    <ul className="run-list">
      {p.jobs.map(({ attempt: a }) => (
        <li key={a.id}>
          <RunStatus state={a.state} phase={null} progress={null} />
          <span className="run-name">
            {a.projectName}
            <small>{actionWords(a.action)}</small>
          </span>
          <time dateTime={a.createdAt}>{whenWords(a.createdAt)}</time>
          <Link href={`/${a.edition}/runs/${a.id}`}>
            Open<span className="sr-only"> {a.projectName}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
