import { useEffect, useState } from "react";
import { queryOptions } from "@tanstack/react-query";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { keys, watchAttempt, type Api, type StreamView } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";

export const attemptQuery = (api: Api, aid: string) =>
  queryOptions({ queryKey: keys.item("all", "attempt", aid, 0), queryFn: ({ signal }) => unwrap(api.getAttempt(aid, { signal })), gcTime: 0 });

// Keyed by state too: a finished attempt has artifacts that a running one did not.
export const artifactsQuery = (api: Api, aid: string, state: string) =>
  queryOptions({ queryKey: keys.item("all", "artifacts", aid, state), queryFn: ({ signal }) => unwrap(api.listArtifacts(aid, { signal })) });

/** The runs of one simulation. Keyed by the run on screen too, so that a new one is listed at once. */
export const runsQuery = (api: Api, pid: string, shown: string) => queryOptions({
  queryKey: keys.item("all", "runs", `${pid}:${shown}`, 0),
  queryFn: ({ signal }) => unwrap(api.listJobs({ projectId: pid }, { signal })),
  // The list on screen serves until the next is read: the run menu must not leave under the reader's focus.
  placeholderData: (was) => was,
});

/** The stream of one attempt. While another is being read, the last one's view stays, under its own id. */
export function useAttemptStream(api: Api, initial: AttemptSnapshot | undefined): StreamView | null {
  const [view, setView] = useState<StreamView | null>(null);
  const id = initial?.id;
  useEffect(() => {
    if (!initial) return;
    const watcher = watchAttempt({
      initial, api,
      open: (url) => new EventSource(url),
      timers: { set: (fn, ms) => window.setTimeout(fn, ms), clear: (timer) => window.clearTimeout(timer) },
      now: () => Date.now(),
      onState: setView,
    });
    // A closed watcher says nothing more, so the view it left stays until the next one speaks.
    return () => watcher.close();
    // One watcher per attempt: a refetched snapshot of the same attempt must not restart the stream.
  }, [api, id]);
  return view;
}
