// One simulation of the list. What the list does not carry (setup, runs) is read only when the row is on screen.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AttemptSnapshot, ProjectSummary } from "@bstudio/contracts";
import { keys } from "@bstudio/web-client";
import { SimulationRow, StatusChip, type MenuItem, type SimulationRowProps, type SimulationRun } from "@bstudio/ui";
import { allowedActions, canResume } from "../../app/attemptActions.ts";
import { useApi } from "../../app/providers.tsx";
import { unwrap } from "../../app/query.ts";
import { jobsQuery } from "../../features/jobs/api/queries.ts";
import { projectQuery, runFilesQuery } from "../../features/projects/api/queries.ts";
import { actionWords, whenWords } from "../../features/projects/model/runWords.ts";
import { setupLine, timeWords } from "../../features/projects/model/simulations.ts";
import { AtomPicture, type Structure } from "./AtomPicture.tsx";

export type SimulationItemProps = {
  readonly project: ProjectSummary;
  readonly latest: AttemptSnapshot | undefined;
  readonly menu: readonly MenuItem[];
  /** Under "Earlier" a row needs the date; under a day it does not. */
  readonly dated: boolean;
  readonly selection?: SimulationRowProps["selection"];
  readonly rename?: SimulationRowProps["rename"];
  onStop(aid: string): void;
  onRunAgain(a: AttemptSnapshot): void;
  onContinue(a: AttemptSnapshot): void;
};

/** True once the element has been on screen. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "200px" });
    watch.observe(node);
    return () => watch.disconnect();
  }, [seen]);
  return { ref, seen };
}

const chip = (a: AttemptSnapshot) => <StatusChip state={a.state} validity={a.validity} />;

export function SimulationItem(p: SimulationItemProps) {
  const api = useApi();
  const { project } = p;
  const [open, setOpen] = useState(false);
  const { ref, seen } = useSeen<HTMLDivElement>();
  const deleted = project.deletedAt !== null;
  // The list of runs on the page holds the newest ones only; an older simulation asks for its own.
  const own = seen && p.latest === undefined && !deleted;
  const runs = useQuery({ ...jobsQuery(api, { projectId: project.id }), enabled: open || own, ...(open ? {} : { refetchInterval: false as const }) });
  const latest = p.latest ?? runs.data?.items[0]?.attempt;
  const files = useQuery({ ...runFilesQuery(api, latest ?? { id: "", edition: project.edition }), enabled: seen && latest !== undefined });
  // A simulation that never ran is described by what was made for it.
  const unrun = seen && !deleted && latest === undefined && runs.data !== undefined;
  const detail = useQuery({ ...projectQuery(api, project.id), enabled: unrun });
  const revision = detail.data?.structures.at(-1)?.id;
  const stored = useQuery({
    queryKey: keys.item(project.edition, "structure", revision ?? "", 0),
    queryFn: ({ signal }) => unwrap(api.getStructure(revision!, { signal })),
    enabled: unrun && revision !== undefined,
    staleTime: Infinity,
  });
  const structure = (files.data?.config.structure ?? stored.data?.structure) as Structure | undefined;
  const items = runs.data?.items;
  const rows: SimulationRun[] | null = items
    ? items.map(({ attempt: a }, i) => {
        const allowed = allowedActions(a.state);
        return {
          id: a.id,
          title: `Run ${items.length - i}`,
          setupLine: actionWords(a.action),
          chip: chip(a),
          when: { iso: a.createdAt, text: whenWords(a.createdAt) },
          href: `/${a.edition}/runs/${a.id}`,
          ...(canResume(a) ? { onContinue: () => p.onContinue(a) } : {}),
          ...(allowed.retry ? { onRunAgain: () => p.onRunAgain(a) } : {}),
          ...(allowed.cancel ? { onStop: () => p.onStop(a.id) } : {}),
        };
      })
    : null;
  const at = latest?.createdAt ?? project.createdAt;
  return (
    <SimulationRow
      name={project.name}
      {...(deleted ? {} : { href: `/${project.edition}/projects/${project.id}`, expand: { open, runs: rows, onToggle: setOpen } })}
      picture={
        <div ref={ref}>
          <AtomPicture structure={structure} label={`Atoms of ${project.name}`} />
        </div>
      }
      setupLine={project.purgeAt !== null && deleted ? `Removed for good on ${whenWords(project.purgeAt)}` : setupLine(detail.data, files.data?.config)}
      {...(latest ? { chip: chip(latest) } : {})}
      when={{ iso: at, text: p.dated ? whenWords(at) : timeWords(at) }}
      menu={p.menu}
      {...(p.selection ? { selection: p.selection } : {})}
      {...(p.rename ? { rename: p.rename } : {})}
    />
  );
}
