import { useEffect } from "react";
import { queryOptions, useInfiniteQuery, useQueries } from "@tanstack/react-query";
import type { AttemptSnapshot, ProjectSummary, ProjectsQuery } from "@bstudio/contracts";
import { keys, type Api, type ApiError } from "@bstudio/web-client";
import type { Action } from "../../../app/useAction.ts";
import { unwrap } from "../../../app/query.ts";
import type { SimulationsSearch } from "../../../app/search.ts";
import { keyResults, type KeyResult } from "../model/runWords.ts";

/**
 * Every simulation the filters allow, or null until all pages are read: the list is ordered and filtered by runs, which
 * the server's order by creation says nothing about. Unlike the start page, "Active" leaves the archived ones out.
 */
export function useAllSimulations(api: Api, search: SimulationsSearch) {
  const query: ProjectsQuery = {
    ...(search.q ? { q: search.q } : {}),
    ...(search.kind ? { edition: search.kind } : {}),
    ...(search.show === "deleted" ? { deleted: true } : { archived: search.show === "archived" }),
    limit: 100,
  };
  const pages = useInfiniteQuery({
    queryKey: keys.item("all", "projectPages", JSON.stringify(query), 0),
    queryFn: ({ pageParam, signal }) => unwrap(api.listProjects({ ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) }, { signal })),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const { hasNextPage, isFetching, fetchNextPage } = pages;
  useEffect(() => {
    if (hasNextPage && !isFetching) void fetchNextPage();
  }, [hasNextPage, isFetching, fetchNextPage]);
  return { items: pages.data && !hasNextPage ? pages.data.pages.flatMap((p) => p.items) : null, error: pages.error as ApiError | null };
}

export const projectQuery = (api: Api, pid: string) =>
  queryOptions({ queryKey: keys.item("all", "project", pid, 0), queryFn: ({ signal }) => unwrap(api.getProject(pid, { signal })) });

// The intents of a simulation's page, each one request with the row version the user saw.
export function projectIntents(api: Api, action: Action, project: ProjectSummary) {
  const update = (body: { name?: string; archived?: boolean }) =>
    void action.run(() => api.updateProject(project.id, body, { ifMatch: project.rowVersion }));
  return {
    onRename: (_: string, name: string) => update({ name }),
    onArchive: (_: string, archived: boolean) => update({ archived }),
    onDuplicate: () => void action.run(() => api.createProject({ name: `${project.name} copy`, edition: project.edition, duplicateOf: project.id })),
  };
}

/** The configuration and results of one run. */
export const runFilesQuery = (api: Api, attempt: Pick<AttemptSnapshot, "id" | "edition">) =>
  queryOptions({
    queryKey: keys.item(attempt.edition, "keyResults", attempt.id, 0),
    queryFn: ({ signal }) => unwrap(api.listArtifacts(attempt.id, { signal })),
  });

/** The key numbers of finished runs, by attempt id. A finished run never changes. */
export function useKeyResults(api: Api, attempts: readonly AttemptSnapshot[]): ReadonlyMap<string, readonly KeyResult[]> {
  const finished = attempts.filter((a) => a.state === "succeeded").slice(0, 12);
  const lists = useQueries({
    queries: finished.map((a) => ({
      queryKey: keys.item(a.edition, "keyResults", a.id, 0),
      queryFn: ({ signal }: { signal: AbortSignal }) => unwrap(api.listArtifacts(a.id, { signal })),
      staleTime: Infinity,
    })),
  });
  return new Map(finished.map((a, i) => [a.id, keyResults(lists[i]?.data?.manifest ?? null)]));
}
