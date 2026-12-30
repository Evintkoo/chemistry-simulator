import { queryOptions } from "@tanstack/react-query";
import type { JobsQuery } from "@bstudio/contracts";
import { keys, type Api } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";

// Refetched every 5 s while the page is visible, and on focus and reconnect.
export function jobsQuery(api: Api, search: JobsQuery) {
  return queryOptions({
    queryKey: keys.item(search.edition ?? "all", "jobs", JSON.stringify(search), 0),
    queryFn: ({ signal }) => unwrap(api.listJobs(search, { signal })),
    refetchInterval: 5000,
  });
}
