import type { Option } from "@bstudio/contracts";
import type { ReactNode } from "react";
import { SegmentedControl } from "./SegmentedControl.tsx";
import "../atoms/atoms.css";
import "./molecules.css";

export type TransportBarProps = {
  readonly paused: boolean;
  /** Absent: there is nothing to hold, so no Play or Pause button. */
  onPausedChange?: ((paused: boolean) => void) | undefined;
  /** For example 0.5x, 1x, full speed. */
  readonly speed?: { readonly value: string; readonly options: readonly Option[]; onChange(value: string): void };
  /** Replay: a scrubber over stored frames. */
  readonly scrubber?: { readonly value: number; readonly max: number; readonly valueText: string; onChange(value: number): void };
  /** Live: how far the run is, 0 to 1; null = unknown. Ignored when there is a scrubber. */
  readonly progress?: number | null;
  readonly disabled?: boolean;
  /** Cancel, full screen, downloads. */
  readonly children?: ReactNode;
};

export function TransportBar(p: TransportBarProps) {
  return (
    <div className="ui-transport" role="group" aria-label="Playback">
      {p.onPausedChange && (
        <button type="button" className="ui-btn ui-play" data-variant="primary" disabled={p.disabled} onClick={() => p.onPausedChange?.(!p.paused)}>
          <span aria-hidden="true" className={p.paused ? "ui-icon-play" : "ui-icon-pause"} />
          {p.paused ? "Play" : "Pause"}
        </button>
      )}
      {p.scrubber ? (
        <label className="ui-scrubber">
          <span className="sr-only">Frame</span>
          <input
            type="range"
            min={0}
            max={p.scrubber.max}
            step={1}
            value={p.scrubber.value}
            aria-valuetext={p.scrubber.valueText}
            onChange={(e) => p.scrubber?.onChange(Number(e.target.value))}
          />
          <span className="num" aria-hidden="true">
            {p.scrubber.valueText}
          </span>
        </label>
      ) : (
        <span className="ui-scrubber">
          {p.progress !== undefined && (
            <span className="ui-progress" role="progressbar" aria-label="Run progress" aria-valuemin={0} aria-valuemax={1} aria-valuenow={p.progress ?? undefined}
              data-indeterminate={p.progress === null ? "" : undefined}>
              <span style={p.progress === null ? undefined : { width: `${p.progress * 100}%` }} />
            </span>
          )}
        </span>
      )}
      {p.speed && <SegmentedControl label="Speed" value={p.speed.value} options={p.speed.options} disabled={p.disabled} onChange={p.speed.onChange} />}
      {p.children}
    </div>
  );
}
