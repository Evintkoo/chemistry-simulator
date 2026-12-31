/** How much work a picture gets. The level follows the measured frame time unless it is chosen by hand. */
export type Level = "high" | "balanced" | "fast";
export type Quality = {
  /** Picture pixels per CSS pixel, for a screen of `ratio` device pixels per CSS pixel. */
  scale(ratio: number): number;
  shadowSize: number;
  aoSamples: number;
  cloudSteps: number;
  bloom: boolean;
  focus: boolean;
};

export const QUALITY: Record<Level, Quality> = {
  high: { scale: (r) => Math.min(Math.max(r, 1.5), 2), shadowSize: 2048, aoSamples: 14, cloudSteps: 144, bloom: true, focus: true },
  balanced: { scale: (r) => Math.min(Math.max(r, 1), 1.25), shadowSize: 1024, aoSamples: 9, cloudSteps: 96, bloom: true, focus: false },
  fast: { scale: (r) => Math.min(r, 1), shadowSize: 0, aoSamples: 6, cloudSteps: 64, bloom: false, focus: false },
};

const ORDER: readonly Level[] = ["high", "balanced", "fast"];
/** A frame may take this long and still keep 60 per second. */
export const SLOW_MS = 18.5;
const WINDOW = 40;

/** Where to begin, before anything is measured. */
export function startLevel(atoms: number, pixels: number): Level {
  if (atoms > 6000 || pixels > 2_600_000) return "balanced";
  return "high";
}

/** Watches the time between frames; answers with a lower level when they stay too long. */
export function createGovernor(start: Level) {
  let level = start;
  let times: number[] = [];
  return {
    get level(): Level {
      return level;
    },
    reset(next: Level): void {
      level = next;
      times = [];
    },
    /** `ms` since the previous frame of an animation. */
    frame(ms: number): Level {
      // A pause is not a slow frame.
      if (ms > 250) return level;
      times.push(ms);
      if (times.length >= WINDOW) {
        const median = times.sort((a, b) => a - b)[WINDOW >> 1]!;
        if (median > SLOW_MS) level = ORDER[Math.min(ORDER.indexOf(level) + 1, ORDER.length - 1)]!;
        times = [];
      }
      return level;
    },
  };
}
