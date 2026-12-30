import { queryOptions } from "@tanstack/react-query";
import { keys, type Api } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";

export const preferencesQuery = (api: Api) =>
  queryOptions({ queryKey: keys.item("all", "preferences", "me", 0), queryFn: ({ signal }) => unwrap(api.getPreferences({ signal })) });

export const capabilitiesQuery = (api: Api) =>
  queryOptions({
    queryKey: keys.item("all", "capabilities", "me", 0),
    queryFn: ({ signal }) => unwrap(api.capabilities({ signal })),
    // The header shows the queue: read it again while it holds anything, so it follows runs to their end.
    refetchInterval: (query) => {
      const queue = query.state.data?.queue;
      return queue && queue.queued + queue.running > 0 ? 2000 : false;
    },
  });
