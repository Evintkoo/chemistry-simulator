import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ExportResponse } from "@bstudio/contracts";
import { keys, sendOnce, type Api, type ApiError } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";
import { exportPollMs, exportView } from "../model/viewModels.ts";

export function useExport(api: Api) {
  const [intents] = useState(() => new Map<string, string>());
  const [created, setCreated] = useState<ExportResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const polled = useQuery({
    queryKey: keys.item("all", "export", created?.id ?? "", 0),
    queryFn: ({ signal }) => unwrap(api.getExport(created?.id ?? "", { signal })),
    enabled: created !== null,
    refetchInterval: (query) => exportPollMs(query.state.data?.state ?? "queued"),
  });
  const current = created ? (polled.data ?? created) : null;
  return {
    ...exportView(current, current ? api.exportDownloadUrl(current.id) : ""),
    error: error ?? (polled.error as ApiError | null),
    async start(attemptIds: readonly string[]) {
      setError(null);
      const r = await sendOnce(intents, `export:${[...attemptIds].sort().join(",")}`,
        (idempotencyKey) => api.createExport({ attemptIds: [...attemptIds] }, { idempotencyKey }));
      if (r.ok) setCreated(r.value);
      else setError(r.error);
    },
  };
}
