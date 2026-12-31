// DS-DM04: frame slider and playback of the stored frames, on the same bar as the main replay.
import type { ReactNode } from "react";
import { TransportBar } from "@bstudio/ui";

export type TrajectoryScrubberProps = {
  readonly count: number;
  readonly index: number;
  readonly playing: boolean;
  readonly state: "loading" | "ready" | "partial" | "missing";
  onSeek(i: number): void;
  onPlay(): void;
  onPause(): void;
  /** Downloads of the shown frame. */
  readonly children?: ReactNode;
};

const NOTE = { loading: "Loading frame", ready: null, partial: "Partial: the run did not finish", missing: "No stored frames" } as const;

export function TrajectoryScrubber(p: TrajectoryScrubberProps) {
  if (p.state === "missing") return <p role="status">{NOTE.missing}</p>;
  const last = Math.max(0, p.count - 1);
  return (
    <TransportBar paused={!p.playing}
      onPausedChange={(paused) => {
        if (paused) return p.onPause();
        // Play from the start when the end is on screen.
        if (p.index >= last) p.onSeek(0);
        p.onPlay();
      }}
      scrubber={{ value: p.index, max: last, valueText: `Frame ${p.index + 1} of ${p.count}`, onChange: p.onSeek }}>
      {NOTE[p.state] !== null && <span role="status">{NOTE[p.state]}</span>}
      {p.children}
    </TransportBar>
  );
}
