// Watches a run's live preview while it runs, keeps its newest frame and history, and sends pause and speed.
import { useEffect, useRef, useState } from "react";
import { setLiveControl, watchLive, type Api, type ApiError, type LiveFrame, type LiveState } from "@bstudio/web-client";
import { appendFrame, emptyHistory, type History } from "../model/liveData.ts";
import { controlStep, startControl, type Control, type ControlEvent } from "../model/transport.ts";

export type LiveRun = {
  readonly frame: LiveFrame | null;
  readonly history: History;
  readonly watch: LiveState | null;
  readonly seen: { readonly firstFrameAt: number | null; readonly lastFrameAt: number | null };
  /** Whether the run has a live picture; null until the server says. */
  readonly pictured: boolean | null;
  /** The pause and speed in force. */
  readonly control: Control;
  readonly error: ApiError | null;
  send(event: ControlEvent): void;
};

/** The origin the API is served from; empty in the app, a test server's in tests. */
export const originOf = (api: Api): string => api.eventsUrl("x", 0).split("/api/v1/")[0]!;

const nothing = { frame: null, history: emptyHistory, watch: null, seen: { firstFrameAt: null, lastFrameAt: null } };

export function useLiveRun(api: Api, attemptId: string, action: string, running: boolean): LiveRun {
  const [got, setGot] = useState<Pick<LiveRun, "frame" | "history" | "watch" | "seen">>(nothing);
  // Null until the server or the viewer says: the action, and so the default speed, is not known at first.
  const [inForce, setControl] = useState<Control | null>(null);
  const control = inForce ?? startControl(action);
  const [pictured, setPictured] = useState<boolean | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const attempt = useRef(attemptId);

  useEffect(() => {
    // What was seen stays for the replay when the run ends; another attempt starts empty.
    if (attempt.current !== attemptId) {
      attempt.current = attemptId;
      setGot(nothing);
      setControl(null);
      setPictured(null);
      setError(null);
    }
    if (!running) return;
    const watcher = watchLive(attemptId,
      (frame) => setGot((was) => {
        const now = Date.now();
        return {
          frame, watch: was.watch,
          history: appendFrame(was.history, { ...frame.header, total: frame.header.total }),
          seen: { firstFrameAt: was.seen.firstFrameAt ?? now, lastFrameAt: now },
        };
      }),
      (watch) => setGot((was) => ({ ...was, watch })),
      {
        baseUrl: originOf(api),
        // What the server holds replaces what was asked: it may have resumed the run by itself.
        onControl: ({ live, paused, stepsPerSecond }) => {
          setPictured(live);
          if (live) setControl({ paused, stepsPerSecond });
        },
      });
    return () => watcher.close();
  }, [api, attemptId, running]);

  const send = (event: ControlEvent) => {
    const next = controlStep(control, event);
    setControl(next);
    setError(null);
    void setLiveControl(attemptId, next, { baseUrl: originOf(api) }).then((r) => {
      // A run that ended meanwhile refuses the change, which needs no words: the page shows that it ended.
      if (!r.ok && r.error.code !== "conflict") {
        setError(r.error);
        setControl(control);
      }
    });
  };

  return { ...got, pictured, control, error, send };
}
