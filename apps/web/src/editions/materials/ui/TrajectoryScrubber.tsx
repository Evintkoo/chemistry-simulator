// DS-DM04: frame slider and playback of the stored frames.
import { Button, Slider } from "@bstudio/ui";

export type TrajectoryScrubberProps = {
  readonly count: number;
  readonly index: number;
  readonly label: { step: string; time: string | null };
  readonly playing: boolean;
  readonly state: "loading" | "ready" | "partial" | "missing";
  onSeek(i: number): void;
  onPlay(): void;
  onPause(): void;
};

const NOTE = { loading: "Loading frame", ready: null, partial: "Partial: the run did not finish", missing: "No stored frames" } as const;

export function TrajectoryScrubber(p: TrajectoryScrubberProps) {
  if (p.state === "missing") return <p role="status">{NOTE.missing}</p>;
  const at = `Frame ${p.index + 1} of ${p.count}`;
  return (
    <div className="ui-row">
      <Button variant="secondary" onPress={p.playing ? p.onPause : p.onPlay}>{p.playing ? "Pause" : "Play"}</Button>
      <Slider id="trajectory-frame" label="Frame" value={p.index} min={0} max={Math.max(0, p.count - 1)} step={1}
        valueText={`${at}, ${p.label.step}`} onChange={p.onSeek} />
      <span>{p.label.step}</span>
      {p.label.time !== null && <span>Time {p.label.time}</span>}
      {NOTE[p.state] !== null && <span role="status">{NOTE[p.state]}</span>}
    </div>
  );
}
