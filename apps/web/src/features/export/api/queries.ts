import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ExportResponse } from "@bstudio/contracts";
import { keys, sendOnce, type Api, type ApiError } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";
import { exportPollMs, exportView } from "../model/viewModels.ts";

/** `of` names what is on screen: an export made from something else is not offered beside it. */
export function useExport(api: Api, of = "") {
  const [intents] = useState(() => new Map<string, string>());
  const [created, setCreated] = useState<{ of: string; response: ExportResponse } | null>(null);
  const [error, setError] = useState<{ of: string; cause: ApiError } | null>(null);
  const made = created?.of === of ? created.response : null;
  const polled = useQuery({
    queryKey: keys.item("all", "export", made?.id ?? "", 0),
    queryFn: ({ signal }) => unwrap(api.getExport(made?.id ?? "", { signal })),
    enabled: made !== null,
    refetchInterval: (query) => exportPollMs(query.state.data?.state ?? "queued"),
  });
  const current = made ? (polled.data ?? made) : null;
  return {
    ...exportView(current, current ? api.exportDownloadUrl(current.id) : ""),
    error: (error?.of === of ? error.cause : null) ?? (polled.error as ApiError | null),
    async start(attemptIds: readonly string[]) {
      setError(null);
      const r = await sendOnce(intents, `export:${[...attemptIds].sort().join(",")}`,
        (idempotencyKey) => api.createExport({ attemptIds: [...attemptIds] }, { idempotencyKey }));
      if (r.ok) setCreated({ of, response: r.value });
      else setError({ of, cause: r.error });
    },
  };
}
