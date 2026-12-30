import { useEffect, useState } from "react";
import type { ApiError } from "@bstudio/web-client";
import { perform, runFlow, type Flow } from "./flow.ts";
import { useApi, useArtifactClient } from "./providers.tsx";

export type FlowState<T> = { state: "loading" } | { state: "error"; error: ApiError } | { state: "ready"; value: T };

// Runs once per flow identity, so callers memoize the flow.
export function useFlow<T>(flow: Flow<T>): FlowState<T> {
  const api = useApi();
  const client = useArtifactClient();
  const [held, setHeld] = useState<{ flow: Flow<T>; state: FlowState<T> } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    runFlow((e) => perform(api, client, e, abort.signal), flow).then(
      (r) => {
        if (!abort.signal.aborted) setHeld({ flow, state: r.ok ? { state: "ready", value: r.value } : { state: "error", error: r.error } });
      },
      // An aborted request rejects; nothing is left to show.
      (e: unknown) => { if (!abort.signal.aborted) throw e; },
    );
    return () => abort.abort();
  }, [flow, api, client]);
  return held?.flow === flow ? held.state : { state: "loading" };
}
