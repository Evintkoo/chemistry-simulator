import { queryOptions, useInfiniteQuery } from "@tanstack/react-query";
import type { JobListResponse, JobsQuery } from "@bstudio/contracts";
import { keys, type Api, type ApiError } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";

// Refetched every 5 s while the page is visible, and on focus and reconnect.
export function jobsQuery(api: Api, search: JobsQuery) {
  return queryOptions({
    queryKey: keys.item(search.edition ?? "all", "jobs", JSON.stringify(search), 0),
    queryFn: ({ signal }) => unwrap(api.listJobs(search, { signal })),
    refetchInterval: 5000,
  });
}

export type RunPages = {
  /** Every page read so far, newest first. */
  readonly jobs: JobListResponse | null;
  readonly error: ApiError | null;
  /** Reads the next older page; null when there is none. */
  readonly older: (() => void) | null;
  readonly reading: boolean;
};

/** For the places where a run is chosen: the server's pages, added one after another. */
export function useRunPages(api: Api, search: JobsQuery): RunPages {
  const pages = useInfiniteQuery({
    queryKey: keys.item(search.edition ?? "all", "jobPages", JSON.stringify(search), 0),
    queryFn: ({ pageParam, signal }) =>
      unwrap(api.listJobs({ ...search, ...(pageParam === "" ? {} : { cursor: pageParam }) }, { signal })),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 5000,
  });
  const read = pages.data?.pages;
  return {
    jobs: read ? { items: read.flatMap((p) => p.items), nextCursor: read.at(-1)!.nextCursor } : null,
    error: pages.error as ApiError | null,
    older: pages.hasNextPage ? () => void pages.fetchNextPage() : null,
    reading: pages.isFetchingNextPage,
  };
}
