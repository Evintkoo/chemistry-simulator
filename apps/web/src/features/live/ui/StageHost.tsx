// The one stage of the run page. Whoever has something to show (the live run, the replay, a verdict) publishes its
// parts; the stage itself stays mounted, so the picture and the camera survive a run starting, ending or changing.
import { useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { StageData } from "@bstudio/ui-science";
import { RunStage, type StageParts } from "./RunStage.tsx";

type Shown = { readonly label: string; readonly parts: StageParts };
/** A start not yet calculated, shown in place of the run's picture. */
export type StagePreviewing = {
  readonly data: StageData; readonly badge: ReactNode;
  /** Said over the transport, which still belongs to the run. */
  readonly note?: string | undefined;
};

function createStore() {
  let shown: Shown | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => shown,
    set(next: Shown) {
      shown = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

type Store = ReturnType<typeof createStore>;

function Publish({ store, label, parts }: Shown & { readonly store: Store }) {
  useLayoutEffect(() => store.set({ label, parts }));
  return null;
}

function Outlet({ store, preview }: { readonly store: Store; readonly preview: StagePreviewing | null }) {
  const shown = useSyncExternalStore(store.subscribe, store.get);
  if (!shown) return null;
  const parts = preview ? {
    ...shown.parts, data: preview.data, readouts: null, badge: preview.badge,
    ...(preview.note && shown.parts.transport
      ? { transport: <><p className="live-transport-note">{preview.note}</p>{shown.parts.transport}</> } : {}),
  } : shown.parts;
  return <RunStage label={shown.label} parts={parts} />;
}

export function useStageHost() {
  const [store] = useState(createStore);
  return {
    publish: (label: string) => (parts: StageParts): ReactNode => <Publish store={store} label={label} parts={parts} />,
    /** Where the stage is drawn. */
    stage: (preview: StagePreviewing | null) => <Outlet store={store} preview={preview} />,
  };
}
