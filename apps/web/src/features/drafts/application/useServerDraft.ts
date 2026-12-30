import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "@bstudio/web-client";
import { createDraftSync, initialSync, type DraftSync, type Section, type SyncState } from "../model/draftSync.ts";

export type ServerDraft = {
  state: SyncState;
  edit(section: Section, value: object | null): void;
  flush(): void;
  settled(): Promise<SyncState["status"]>;
  useServer(): void;
  keepMine(): void;
};

export function useServerDraft(api: Api, projectId: string): ServerDraft {
  const [state, setState] = useState<SyncState>(initialSync);
  const sync = useRef<DraftSync | null>(null);
  useEffect(() => {
    setState(initialSync);
    const created = createDraftSync({
      api, projectId, target: window, onState: setState,
      timers: { set: (fn, ms) => window.setTimeout(fn, ms), clear: (id) => window.clearTimeout(id) },
    });
    sync.current = created;
    return () => {
      sync.current = null;
      created.close();
    };
  }, [api, projectId]);
  return {
    state,
    edit: useCallback((section: Section, value: object | null) => sync.current?.edit(section, value), []),
    flush: useCallback(() => sync.current?.flush(), []),
    settled: useCallback(() => sync.current?.settled() ?? Promise.resolve("saved" as const), []),
    useServer: useCallback(() => sync.current?.useServer(), []),
    keepMine: useCallback(() => sync.current?.keepMine(), []),
  };
}
